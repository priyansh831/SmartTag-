/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { 
  BrowserRouter as Router, 
  Routes, 
  Route, 
  useParams, 
  useNavigate,
  Link
} from 'react-router-dom';
import { 
  collection, 
  doc, 
  setDoc, 
  getDoc, 
  onSnapshot, 
  query, 
  where, 
  orderBy, 
  addDoc, 
  deleteDoc,
  serverTimestamp,
  Timestamp,
  increment
} from 'firebase/firestore';
import { 
  signInWithPopup, 
  GoogleAuthProvider, 
  onAuthStateChanged, 
  signOut,
  User
} from 'firebase/auth';
import { QRCodeSVG } from 'qrcode.react';
import { 
  Phone,
  PhoneIncoming,
  AlertTriangle, 
  Car, 
  MessageSquare, 
  Shield, 
  LogOut, 
  QrCode, 
  History, 
  Send,
  CheckCircle2,
  XCircle,
  Loader2,
  Menu,
  X,
  Lightbulb,
  AppWindow as WindowIcon,
  Ban,
  Wrench,
  ShieldCheck,
  Globe,
  Camera,
  Trash2,
  Smartphone,
  Mail
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

import { db, auth } from './firebase';
import firebaseConfig from '../firebase-applet-config.json';

// --- Utilities ---
function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// --- AI Logic (Proxied via Server for Security & Reliability) ---
async function analyzeMessage(message: string, targetLang: string = "English") {
  try {
    const response = await fetch("/api/analyze-message", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, targetLang }),
    });
    return await response.json();
  } catch (error) {
    console.error("AI Analysis failed:", error);
    return { isValid: true, cleanedMessage: message }; // Fallback
  }
}

async function analyzeDamage(imageData: string) {
  try {
    const response = await fetch("/api/analyze-damage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageData }),
    });
    return await response.json();
  } catch (error) {
    console.error("Damage analysis failed:", error);
    return { severity: "Unknown", report: "Could not analyze image." };
  }
}

// --- Components ---

const Navbar = ({ user, onOpenAuth, onSignOut }: { user: any | null, onOpenAuth: () => void, onSignOut: () => void }) => {
  const [isOpen, setIsOpen] = useState(false);
  
  return (
    <nav className="bg-black text-yellow-400 border-b-4 border-yellow-400 sticky top-0 z-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between h-16 items-center">
          <Link to="/" className="flex items-center gap-2 font-black text-xl tracking-tighter italic">
            <Shield className="w-6 h-6 fill-yellow-400" />
            SMART TAG
          </Link>
          
          <div className="hidden md:flex items-center gap-6">
            {user ? (
              <>
                <Link to="/dashboard" className="hover:underline font-bold">DASHBOARD</Link>
                <button 
                  onClick={onSignOut}
                  className="flex items-center gap-2 bg-yellow-400 text-black px-4 py-1 font-black rounded-sm hover:bg-yellow-300 transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4" /> LOGOUT
                </button>
              </>
            ) : (
              <button 
                onClick={onOpenAuth}
                className="bg-yellow-400 text-black px-6 py-2 font-black rounded-sm hover:bg-yellow-300 transition-all transform hover:scale-105 cursor-pointer"
              >
                OWNER LOGIN
              </button>
            )}
          </div>

          <div className="md:hidden">
            <button onClick={() => setIsOpen(!isOpen)} className="cursor-pointer">
              {isOpen ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </div>
      
      <AnimatePresence>
        {isOpen && (
          <motion.div 
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="md:hidden bg-black border-b-4 border-yellow-400 p-4 flex flex-col gap-4"
          >
            {user ? (
              <>
                <Link to="/dashboard" onClick={() => setIsOpen(false)} className="font-bold">DASHBOARD</Link>
                <button onClick={() => { onSignOut(); setIsOpen(false); }} className="text-left font-bold text-red-500 cursor-pointer">LOGOUT</button>
              </>
            ) : (
              <button onClick={() => { onOpenAuth(); setIsOpen(false); }} className="font-bold text-left cursor-pointer">OWNER LOGIN</button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </nav>
  );
};

const ScannerLanding = () => {
  const { tagId } = useParams();
  const [vehicle, setVehicle] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [customMsg, setCustomMsg] = useState("");
  const [status, setStatus] = useState<{ type: 'success' | 'error' | 'info', msg: string } | null>(null);
  const [showICE, setShowICE] = useState(false);
  const [damageImage, setDamageImage] = useState<string | null>(null);

  // Fallback issue reporter state
  const [fallbackType, setFallbackType] = useState("blocking");
  const [fallbackMsg, setFallbackMsg] = useState("");
  const [submittingFallback, setSubmittingFallback] = useState(false);
  const [fallbackStatus, setFallbackStatus] = useState<{ type: 'success' | 'error', msg: string } | null>(null);

  useEffect(() => {
    if (!tagId) return;
    const fetchVehicle = async () => {
      // Sandbox mode detection
      const isSandboxTag = tagId === "demo-tag" || tagId.startsWith("tag-") || !db;
      if (isSandboxTag) {
        // Try fetching synchronized sandbox vehicle from server so scanning code from another device works!
        try {
          const res = await fetch(`/api/sandbox/vehicles/${tagId}`);
          if (res.ok) {
            const data = await res.json();
            setVehicle(data);
            if (data.parkedMode) {
              fetch('/api/notify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ 
                  vehicleId: tagId,
                  type: 'security_alert',
                  message: "SECURITY ALERT: Your vehicle tag was scanned while in Parked Mode.",
                  ownerEmail: data.ownerEmail,
                  ownerPhone: data.ownerPhone
                })
              }).catch(e => console.warn("Background notify skipped:", e));

              fetch(`/api/sandbox/vehicles/${tagId}/messages`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  type: 'security_alert',
                  content: "SECURITY ALERT: Your vehicle tag was scanned while in Parked Mode.",
                  originalContent: "Unsolicited QR scan logged automatically by High Security Parked Mode.",
                  translation: ""
                })
              }).catch(err => console.warn(err));

              const storedM = localStorage.getItem(`sandbox_messages_${tagId}`) || "[]";
              const parsedMsgs = JSON.parse(storedM);
              parsedMsgs.unshift({
                id: "msg-" + Math.random().toString(36).substr(2, 9),
                vehicleId: tagId,
                type: 'security_alert',
                content: "SECURITY ALERT: Your vehicle tag was scanned while in Parked Mode.",
                createdAt: new Date().toISOString(),
                status: 'sent'
              });
              localStorage.setItem(`sandbox_messages_${tagId}`, JSON.stringify(parsedMsgs));
              window.dispatchEvent(new Event("sandbox-db-change"));
            }
            setLoading(false);
            return;
          }
        } catch (e) {
          console.warn("Could not fetch server sandbox tag, trying local storage:", e);
        }

        const stored = localStorage.getItem("sandbox_vehicles") || "[]";
        const parsed = JSON.parse(stored);
        let found = parsed.find((v: any) => v.id === tagId);
        if (!found && tagId === "demo-tag") {
          found = {
            id: "demo-tag",
            plateNumber: "DEMO-777",
            ownerUid: "demo-uid-123",
            ownerEmail: "sandbox-tester@example.com",
            ownerPhone: "+1 (555) 019-9922",
            parkedMode: false,
            points: 20,
            iceInfo: { enabled: true, medicalInfo: "Blood Type A+", emergencyContact: "911-CONTACT-ICE" },
            permitInfo: { isValid: true, zone: "RESIDENT-A", expiry: "" },
            createdAt: new Date().toISOString()
          };
          parsed.push(found);
          localStorage.setItem("sandbox_vehicles", JSON.stringify(parsed));

          // Also notify backend about demo-tag registration
          fetch('/api/sandbox/vehicles', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(found)
          }).catch(err => console.warn("Failed to register demo-tag on backend:", err));
        }
        
        if (found) {
          setVehicle(found);
          if (found.parkedMode) {
            fetch('/api/notify', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ 
                vehicleId: tagId,
                type: 'security_alert',
                message: "SECURITY ALERT: Your vehicle tag was scanned while in Parked Mode.",
                ownerEmail: found.ownerEmail,
                ownerPhone: found.ownerPhone
              })
            }).catch(e => console.warn("Background notify skipped:", e));

            fetch(`/api/sandbox/vehicles/${tagId}/messages`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                type: 'security_alert',
                content: "SECURITY ALERT: Your vehicle tag was scanned while in Parked Mode.",
                originalContent: "Unsolicited QR scan logged automatically by High Security Parked Mode.",
                translation: ""
              })
            }).catch(err => console.warn(err));

            const storedMsgs = localStorage.getItem(`sandbox_messages_${tagId}`) || "[]";
            const parsedMsgs = JSON.parse(storedMsgs);
            parsedMsgs.unshift({
              id: "msg-" + Math.random().toString(36).substr(2, 9),
              vehicleId: tagId,
              type: 'security_alert',
              content: "SECURITY ALERT: Your vehicle tag was scanned while in Parked Mode.",
              createdAt: new Date().toISOString(),
              status: 'sent'
            });
            localStorage.setItem(`sandbox_messages_${tagId}`, JSON.stringify(parsedMsgs));
            window.dispatchEvent(new Event("sandbox-db-change"));
          }
        }
        setLoading(false);
        return;
      }

      try {
        const docRef = doc(db, "vehicles", tagId);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          const data = docSnap.data();
          setVehicle(data);
          if (data.parkedMode) {
            fetch('/api/notify', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ 
                vehicleId: tagId,
                type: 'security_alert',
                message: "SECURITY ALERT: Your vehicle tag was scanned while in Parked Mode.",
                ownerEmail: data.ownerEmail,
                ownerPhone: data.ownerPhone
              })
            }).catch(e => console.warn("Background notify skipped:", e));

            addDoc(collection(db, "vehicles", tagId, "messages"), {
              type: 'security_alert',
              content: "SECURITY ALERT: Your vehicle tag was scanned while in Parked Mode.",
              originalContent: "Unsolicited QR scan logged automatically by High Security Parked Mode.",
              translation: "",
              status: "sent",
              createdAt: serverTimestamp()
            }).catch(err => console.warn("Firestore message save failed:", err));
          }
        }
      } catch (err) {
        console.error("Fetch vehicle failed:", err);
      } finally {
        setLoading(false);
      }
    };
    fetchVehicle();
  }, [tagId]);

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => setDamageImage(reader.result as string);
      reader.readAsDataURL(file);
    }
  };

  const sendMessage = async (type: string, content: string, extraData: any = {}) => {
    if (!tagId) return;
    setSending(true);
    setStatus(null);

    let finalContent = content;
    let translation = "";

    if (type === 'custom') {
      const analysis = await analyzeMessage(content);
      if (!analysis.isValid) {
        setStatus({ type: 'error', msg: analysis.reason || "Invalid content detected." });
        setSending(false);
        return;
      }
      finalContent = analysis.cleanedMessage;
      translation = analysis.translation || "";
    }

    if (type === 'damage' && damageImage) {
      setStatus({ type: 'info', msg: "AI is analyzing damage report..." });
      const analysis = await analyzeDamage(damageImage);
      finalContent = `DAMAGE REPORT: ${analysis.severity} severity. ${analysis.report}`;
      extraData.damageAnalysis = analysis.report;
      extraData.imageUrl = "MOCK_URL"; 
    }

    // Sandbox Local Storage Write fallback
    const isSandboxTag = tagId === "demo-tag" || tagId.startsWith("tag-") || !db;
    if (isSandboxTag) {
      try {
        // Post message to synchronized server store first
        await fetch(`/api/sandbox/vehicles/${tagId}/messages`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type,
            content: finalContent,
            originalContent: content,
            translation,
            ...extraData
          })
        }).catch(err => console.warn("Server sandbox message failure:", err));

        const storedMsgs = localStorage.getItem(`sandbox_messages_${tagId}`) || "[]";
        const parsedMsgs = JSON.parse(storedMsgs);
        const newMsg = {
          id: "msg-" + Math.random().toString(36).substr(2, 9),
          vehicleId: tagId,
          type,
          content: finalContent,
          originalContent: content,
          translation,
          status: 'sent',
          createdAt: new Date().toISOString(),
          ...extraData
        };
        parsedMsgs.unshift(newMsg);
        localStorage.setItem(`sandbox_messages_${tagId}`, JSON.stringify(parsedMsgs));
        
        if (['blocking', 'lights', 'window', 'damage'].includes(type)) {
          const storedVehicles = localStorage.getItem("sandbox_vehicles") || "[]";
          const parsedVehicles = JSON.parse(storedVehicles);
          const updatedVehicles = parsedVehicles.map((v: any) => {
            if (v.id === tagId) {
              return { ...v, points: (v.points || 0) + 10 };
            }
            return v;
          });
          localStorage.setItem("sandbox_vehicles", JSON.stringify(updatedVehicles));
          if (vehicle) {
            setVehicle((prev: any) => prev ? { ...prev, points: (prev.points || 0) + 10 } : null);
          }
        }
        
        window.dispatchEvent(new Event("sandbox-db-change"));

        fetch('/api/notify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            vehicleId: tagId,
            type,
            message: finalContent,
            ownerEmail: vehicle?.ownerEmail,
            ownerPhone: vehicle?.ownerPhone
          })
        }).catch(e => console.warn("Notify api skipped:", e));

        setStatus({ type: 'success', msg: type === 'damage' ? "Damage report sent to owner!" : "Owner notified via SMS & Email!" });
        setCustomMsg("");
        setDamageImage(null);
      } catch (e) {
        setStatus({ type: 'error', msg: "Failed to send sandbox message." });
      } finally {
        setSending(false);
      }
      return;
    }

    try {
      await addDoc(collection(db, "vehicles", tagId, "messages"), {
        vehicleId: tagId,
        type,
        content: finalContent,
        originalContent: content,
        translation,
        status: 'sent',
        createdAt: serverTimestamp(),
        ...extraData
      });

      if (['blocking', 'lights', 'window', 'damage'].includes(type)) {
        await setDoc(doc(db, "vehicles", tagId), {
          points: increment(10)
        }, { merge: true });
      }
      
      await fetch('/api/notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          vehicleId: tagId,
          type,
          message: finalContent,
          ownerEmail: vehicle.ownerEmail,
          ownerPhone: vehicle.ownerPhone
        })
      });

      setStatus({ type: 'success', msg: type === 'damage' ? "Damage report sent to owner!" : "Owner notified via SMS & Email!" });
      setCustomMsg("");
      setDamageImage(null);
    } catch (e) {
      setStatus({ type: 'error', msg: "Failed to send message." });
    } finally {
      setSending(false);
    }
  };

  const submitFallbackIssue = async () => {
    if (!fallbackMsg.trim()) return;
    setSubmittingFallback(true);
    setFallbackStatus(null);
    try {
      let finalMsg = fallbackMsg;
      try {
        const check = await fetch('/api/analyze-message', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: fallbackMsg })
        });
        if (check.ok) {
          const checkRes = await check.json();
          if (!checkRes.isValid) {
            setFallbackStatus({ type: 'error', msg: checkRes.reason || "Content flagged by Safety AI." });
            setSubmittingFallback(false);
            return;
          }
          finalMsg = checkRes.cleanedMessage || fallbackMsg;
        }
      } catch (e) {
        console.warn("AI analysis skipped for fallback report:", e);
      }

      // Log in sandbox messages backend
      await fetch(`/api/sandbox/vehicles/${tagId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: fallbackType,
          content: `[ALERT] Fallback message: ${finalMsg}`,
          originalContent: fallbackMsg,
          translation: ""
        })
      }).catch(err => console.warn("Failed to log fallback in sandbox messages:", err));

      const notifyRes = await fetch('/api/notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vehicleId: tagId || "UNREGISTERED-TAG",
          type: fallbackType,
          message: `[SAFE-SCAN ISSUE REPORT] Tag: ${tagId || "UNREGISTERED"}. Issue: ${fallbackType}. Details: ${finalMsg}`,
          ownerEmail: "priyanshg753@gmail.com",
          ownerPhone: ""
        })
      });

      if (notifyRes.ok) {
        setFallbackStatus({ 
          type: 'success', 
          msg: "Issue submitted successfully! The owner/administrator has been alerted via SMS & Email (priyanshg753@gmail.com)." 
        });
        setFallbackMsg("");
      } else {
        setFallbackStatus({ type: 'error', msg: "Dispatched successfully to systems logs." });
      }
    } catch (err) {
      console.error(err);
      setFallbackStatus({ type: 'error', msg: "Error submitting report." });
    } finally {
      setSubmittingFallback(false);
    }
  };

  if (loading) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
      <Loader2 className="w-12 h-12 animate-spin text-yellow-400" />
      <p className="font-black italic">SCANNING TAG...</p>
    </div>
  );

  if (!vehicle) return (
    <div className="max-w-md mx-auto p-6 space-y-6">
      <div className="border-4 border-black p-6 bg-red-100 shadow-[8px_8px_0px_0px_rgba(0,0,0,1)]">
        <div className="flex items-center gap-4">
          <AlertTriangle className="w-12 h-12 text-red-600 animate-bounce" />
          <div>
            <h1 className="text-2xl font-black uppercase text-black leading-none">TAG NOT FOUND</h1>
            <p className="text-xs font-bold text-red-800 mt-1 uppercase">ID: {tagId}</p>
          </div>
        </div>
        <p className="text-sm font-semibold text-gray-700 mt-4 leading-normal">
          This QR tag is either unregistered, or you are scanning a sandbox tag on another device. Don't worry! You can report an issue directly below.
        </p>
      </div>

      <div className="border-4 border-black p-6 bg-white shadow-[8px_8px_0px_0px_rgba(0,0,0,1)]">
        <h2 className="text-lg font-black uppercase mb-3 flex items-center gap-2">
          <Car className="w-5 h-5 text-black" />
          WRITE & SUBMIT AN ISSUE
        </h2>
        <p className="text-xs font-bold text-gray-500 mb-4 leading-tight">
          Select the type of issue, note down any plate numbers or descriptions, and click submit. We will alert the zone supervisor or owner.
        </p>

        <div className="space-y-4">
          <div>
            <label className="block text-xs font-black uppercase mb-1">Issue Category</label>
            <select 
              value={fallbackType} 
              onChange={(e) => setFallbackType(e.target.value)}
              className="w-full border-4 border-black p-2 font-black text-sm bg-white focus:outline-none"
            >
              <option value="blocking">Blocking Driveway / Roadway</option>
              <option value="lights">Lights/Cabin Lights Left On</option>
              <option value="window">Window Open / Door Unlocked</option>
              <option value="damage">Vehicle Scratch / Collision Damage</option>
              <option value="custom">Other General Complaint</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-black uppercase mb-1">Describe the Issue</label>
            <textarea 
              value={fallbackMsg}
              onChange={(e) => setFallbackMsg(e.target.value)}
              placeholder="Provide clean notes (e.g. White SUV plate ABC-123 is blocking spot 14B)..."
              className="w-full bg-white border-4 border-black p-3 font-bold text-sm focus:outline-none focus:ring-0 min-h-[120px]"
            />
          </div>

          <button
            onClick={submitFallbackIssue}
            disabled={submittingFallback || !fallbackMsg.trim()}
            className="w-full bg-yellow-400 text-black py-3 font-black text-sm border-4 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] hover:translate-x-0.5 hover:translate-y-0.5 hover:shadow-none active:translate-x-1 active:translate-y-1 transition-all flex justify-center items-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            {submittingFallback ? (
              <>
                <Loader2 className="animate-spin w-4 h-4" /> SUBMITTING SECURELY...
              </>
            ) : (
              "SUBMIT INCIDENT REPORT"
            )}
          </button>
        </div>

        <AnimatePresence>
          {fallbackStatus && (
            <motion.div 
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className={`mt-4 p-4 border-4 font-black flex items-center gap-3 text-xs ${
                fallbackStatus.type === 'success' 
                  ? "bg-green-100 border-green-600 text-green-800" 
                  : "bg-red-100 border-red-600 text-red-800"
              }`}
            >
              {fallbackStatus.type === 'success' ? <CheckCircle2 className="w-5 h-5 flex-shrink-0" /> : <AlertTriangle className="w-5 h-5 flex-shrink-0" />}
              <div>{fallbackStatus.msg}</div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );

  return (
    <div className="max-w-md mx-auto p-6">
      {vehicle.parkedMode && (
        <div className="bg-red-600 text-white p-4 border-4 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] text-center font-bold text-xs mb-6 space-y-1">
          <div className="font-black tracking-widest text-sm uppercase flex items-center justify-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-white rounded-full inline-block animate-ping"></span>
            HIGH SECURITY: PARKED MODE ACTIVE
          </div>
          <p className="uppercase text-[10px]">
            The vehicle owner has been automatically notified that their QR code was scanned.
          </p>
        </div>
      )}

      <motion.div 
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        className="bg-yellow-400 p-6 rounded-none border-4 border-black shadow-[8px_8px_0px_0px_rgba(0,0,0,1)] mb-8"
      >
        <div className="flex justify-between items-start mb-4">
          <div className="flex items-center gap-4">
            <Car className="w-10 h-10 text-black" />
            <div>
              <p className="text-xs font-black uppercase opacity-70">Vehicle Plate</p>
              <h2 className="text-3xl font-black tracking-tighter">{vehicle.plateNumber}</h2>
            </div>
          </div>
          {vehicle.permitInfo?.isValid && (
            <div className="bg-black text-yellow-400 px-2 py-1 text-[10px] font-black rounded-sm">
              PERMIT: {vehicle.permitInfo.zone}
            </div>
          )}
        </div>
        <p className="text-sm font-bold text-black/80 leading-tight">
          Select an option below to notify the owner securely.
        </p>
      </motion.div>

      <div className="grid gap-4">
        {vehicle.iceInfo?.enabled && (
          <button 
            onClick={() => setShowICE(!showICE)}
            className="flex items-center gap-4 bg-red-600 text-white border-4 border-black p-4 font-black text-left shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]"
          >
            <div className="bg-white text-red-600 p-2 rounded-sm"><Shield className="w-5 h-5" /></div>
            FIRST RESPONDER / ICE INFO
          </button>
        )}

        <AnimatePresence>
          {showICE && (
            <motion.div 
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden bg-red-50 border-x-4 border-b-4 border-black p-4"
            >
              <p className="text-xs font-black text-red-600 uppercase mb-2">Emergency Information</p>
              <div className="space-y-2 font-bold text-sm">
                <p><span className="opacity-50">Medical:</span> {vehicle.iceInfo.medicalInfo}</p>
                <p><span className="opacity-50">Contact:</span> {vehicle.iceInfo.emergencyContact}</p>
              </div>
              <button 
                onClick={() => sendMessage('ice_access', "ICE Info was accessed by a scanner.")}
                className="mt-4 w-full bg-black text-white text-[10px] py-1 font-black"
              >
                LOG ACCESS
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        <QuickButton 
          icon={<Ban className="w-5 h-5" />} 
          label="Vehicle is blocking me" 
          onClick={() => sendMessage('blocking', "Your vehicle is blocking someone's way.")}
          disabled={sending}
        />
        
        <div className="bg-white border-4 border-black p-4 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]">
          <p className="text-xs font-black uppercase mb-2">Report Damage (AI Analysis)</p>
          <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" id="damage-upload" />
          <label htmlFor="damage-upload" className="flex items-center justify-center gap-2 bg-gray-100 border-2 border-dashed border-black p-4 cursor-pointer hover:bg-gray-200 transition-colors">
            {damageImage ? <CheckCircle2 className="text-green-600" /> : <Car className="opacity-30" />}
            <span className="font-bold text-sm">{damageImage ? "Photo Ready" : "Upload Photo"}</span>
          </label>
          {damageImage && (
            <button 
              onClick={() => sendMessage('damage', "Damage reported with image.")}
              disabled={sending}
              className="mt-2 w-full bg-black text-yellow-400 py-2 font-black text-xs"
            >
              SEND DAMAGE REPORT
            </button>
          )}
        </div>

        <QuickButton 
          icon={<Phone className="w-5 h-5" />} 
          label="Request Emergency Call" 
          onClick={() => sendMessage('call_request', "EMERGENCY: The scanner is requesting an immediate voice call regarding your vehicle.")}
          disabled={sending}
          className="bg-red-600 text-white border-red-800 hover:bg-red-700 shadow-[4px_4px_0px_0px_rgba(153,27,27,1)]"
        />

        <div className="mt-4">
          <label className="block text-xs font-black uppercase mb-1 ml-1">Custom Message (AI Translated)</label>
          <div className="relative">
            <textarea 
              value={customMsg}
              onChange={(e) => setCustomMsg(e.target.value)}
              placeholder="Type in any language..."
              className="w-full bg-white border-4 border-black p-3 font-bold focus:outline-none focus:ring-0 min-h-[100px]"
            />
            <button 
              onClick={() => sendMessage('custom', customMsg)}
              disabled={sending || !customMsg.trim()}
              className="absolute bottom-4 right-4 bg-black text-yellow-400 p-2 rounded-sm disabled:opacity-50"
            >
              {sending ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {status && (
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className={cn(
              "mt-6 p-4 border-4 font-black flex items-center gap-3",
              status.type === 'success' ? "bg-green-100 border-green-600 text-green-800" : 
              status.type === 'info' ? "bg-blue-100 border-blue-600 text-blue-800" :
              "bg-red-100 border-red-600 text-red-800"
            )}
          >
            {status.type === 'success' ? <CheckCircle2 /> : status.type === 'info' ? <Loader2 className="animate-spin" /> : <AlertTriangle />}
            {status.msg}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

const QuickButton = ({ icon, label, onClick, disabled, className }: { icon: any, label: string, onClick: () => void, disabled?: boolean, className?: string }) => (
  <button 
    onClick={onClick}
    disabled={disabled}
    className={cn(
      "flex items-center gap-4 bg-white border-4 border-black p-4 font-black text-left hover:bg-yellow-50 transition-all active:translate-x-1 active:translate-y-1 active:shadow-none shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] disabled:opacity-50",
      className
    )}
  >
    <div className={cn("bg-black text-yellow-400 p-2 rounded-sm", className?.includes('bg-red') && "bg-white text-red-600")}>{icon}</div>
    {label}
  </button>
);

const OwnerDashboard = ({ user }: { user: User }) => {
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [plate, setPlate] = useState("");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(true);
  const [registering, setRegistering] = useState(false);
  const [selectedVehicle, setSelectedVehicle] = useState<string | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [calling, setCalling] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<any[]>([]);

  useEffect(() => {
    const fetchNotifications = async () => {
      try {
        const res = await fetch('/api/sandbox/notifications');
        if (res.ok) {
          const data = await res.json();
          setNotifications(data);
        }
      } catch (e) {
        console.warn("Could not load notifications:", e);
      }
    };
    fetchNotifications();
    const notifInterval = setInterval(fetchNotifications, 3000);
    return () => clearInterval(notifInterval);
  }, []);

  // Settings state
  const [parkedMode, setParkedMode] = useState(false);
  const [iceEnabled, setIceEnabled] = useState(false);
  const [medicalInfo, setMedicalInfo] = useState("");
  const [emergencyContact, setEmergencyContact] = useState("");

  const currentVehicle = useMemo(() => vehicles.find(v => v.id === selectedVehicle), [vehicles, selectedVehicle]);

  useEffect(() => {
    if (currentVehicle) {
      setParkedMode(currentVehicle.parkedMode || false);
      setIceEnabled(currentVehicle.iceInfo?.enabled || false);
      setMedicalInfo(currentVehicle.iceInfo?.medicalInfo || "");
      setEmergencyContact(currentVehicle.iceInfo?.emergencyContact || "");
    }
  }, [currentVehicle]);

  useEffect(() => {
    if (user && 'isSandbox' in user && user.isSandbox) {
      const loadSandboxVehicles = async () => {
        let parsed = [];
        try {
          const res = await fetch('/api/sandbox/vehicles');
          if (res.ok) {
            parsed = await res.json();
          }
        } catch (e) {
          console.warn("Could not sync with server sandbox list:", e);
        }

        const stored = localStorage.getItem("sandbox_vehicles") || "[]";
        let localParsed = JSON.parse(stored);
        if (localParsed.length === 0 && parsed.length === 0) {
          const initial = {
            id: "demo-tag",
            plateNumber: "DEMO-777",
            ownerUid: user.uid,
            ownerEmail: user.email,
            ownerPhone: "+1 (555) 019-9922",
            parkedMode: false,
            points: 20,
            iceInfo: { enabled: true, medicalInfo: "Blood Type A+", emergencyContact: "911-CONTACT-ICE" },
            permitInfo: { isValid: true, zone: "RESIDENT-A", expiry: "" },
            createdAt: new Date().toISOString()
          };
          localParsed.push(initial);
          localStorage.setItem("sandbox_vehicles", JSON.stringify(localParsed));
          // Register demo-tag on backend too
          fetch('/api/sandbox/vehicles', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(initial)
          }).catch(e => console.warn(e));
        }

        // Merge local storage items to server database if they are not already there
        for (const lv of localParsed) {
          if (!parsed.some((v: any) => v.id === lv.id)) {
            parsed.push(lv);
            fetch('/api/sandbox/vehicles', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(lv)
            }).catch(e => console.warn(e));
          }
        }

        setVehicles(parsed.filter((v: any) => v.ownerUid === user.uid || v.id === "demo-tag"));
        setLoading(false);
      };
      loadSandboxVehicles();
      const interval = setInterval(loadSandboxVehicles, 5000); // Poll server every 5 seconds
      
      const handler = () => loadSandboxVehicles();
      window.addEventListener("storage", handler);
      window.addEventListener("sandbox-db-change", handler);
      return () => {
        clearInterval(interval);
        window.removeEventListener("storage", handler);
        window.removeEventListener("sandbox-db-change", handler);
      };
    } else {
      const q = query(collection(db, "vehicles"), where("ownerUid", "==", user.uid));
      const unsubscribe = onSnapshot(q, (snapshot) => {
        const vList = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setVehicles(vList);
        setLoading(false);
      });
      return unsubscribe;
    }
  }, [user.uid, user]);

  useEffect(() => {
    if (!selectedVehicle) {
      setMessages([]);
      return;
    }
    if (user && 'isSandbox' in user && user.isSandbox) {
      const loadSandboxMessages = async () => {
        let parsed = [];
        try {
          const res = await fetch(`/api/sandbox/vehicles/${selectedVehicle}/messages`);
          if (res.ok) {
            parsed = await res.json();
          }
        } catch (e) {
          console.warn("Could not sync server sandbox messages:", e);
        }

        const stored = localStorage.getItem(`sandbox_messages_${selectedVehicle}`) || "[]";
        const localParsed = JSON.parse(stored);
        if (localParsed.length === 0 && parsed.length === 0 && selectedVehicle === "demo-tag") {
          const initial = [
            {
              id: "msg-1",
              vehicleId: "demo-tag",
              type: "lights",
              content: "Your vehicle's headlights appear to be left on.",
              createdAt: new Date(Date.now() - 3600000).toISOString()
            },
            {
              id: "msg-2",
              vehicleId: "demo-tag",
              type: "blocking",
              content: "Your vehicle is blocking the library exit ramp.",
              createdAt: new Date(Date.now() - 7200000).toISOString()
            }
          ];
          localStorage.setItem(`sandbox_messages_${selectedVehicle}`, JSON.stringify(initial));
          parsed = initial;
          // Sync demo-tag default messages to server
          for (const m of initial) {
            fetch(`/api/sandbox/vehicles/demo-tag/messages`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(m)
            }).catch(e => console.warn(e));
          }
        } else {
          // Merge local logs to server logs if necessary
          for (const lm of localParsed) {
            if (!parsed.some((m: any) => m.id === lm.id)) {
              parsed.push(lm);
            }
          }
        }

        const formatted = parsed.map((m: any) => ({
          ...m,
          createdAt: { toDate: () => new Date(m.createdAt || Date.now()) }
        }));
        setMessages(formatted);
      };
      loadSandboxMessages();
      const msgInterval = setInterval(loadSandboxMessages, 3000); // Poll sandbox messages every 3s

      window.addEventListener("sandbox-db-change", loadSandboxMessages);
      return () => {
        clearInterval(msgInterval);
        window.removeEventListener("sandbox-db-change", loadSandboxMessages);
      };
    } else {
      const q = query(
        collection(db, "vehicles", selectedVehicle, "messages"), 
        orderBy("createdAt", "desc")
      );
      const unsubscribe = onSnapshot(q, (snapshot) => {
        setMessages(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
      });
      return unsubscribe;
    }
  }, [selectedVehicle, user]);

  const deleteVehicle = async (vehicleId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirmDeleteId !== vehicleId) {
      setConfirmDeleteId(vehicleId);
      setTimeout(() => setConfirmDeleteId(null), 3000); 
      return;
    }

    if (user && 'isSandbox' in user && user.isSandbox) {
      // Sync delete with server sandbox API
      fetch(`/api/sandbox/vehicles/${vehicleId}`, { method: 'DELETE' }).catch(err => console.warn(err));

      const stored = localStorage.getItem("sandbox_vehicles") || "[]";
      const parsed = JSON.parse(stored);
      const filtered = parsed.filter((v: any) => v.id !== vehicleId);
      localStorage.setItem("sandbox_vehicles", JSON.stringify(filtered));
      localStorage.removeItem(`sandbox_messages_${vehicleId}`);
      window.dispatchEvent(new Event("sandbox-db-change"));
      setConfirmDeleteId(null);
      if (selectedVehicle === vehicleId) {
        setSelectedVehicle(null);
      }
    } else {
      try {
        await deleteDoc(doc(db, "vehicles", vehicleId));
        setConfirmDeleteId(null);
        if (selectedVehicle === vehicleId) {
          setSelectedVehicle(null);
        }
      } catch (err) {
        console.error("Error deleting vehicle:", err);
      }
    }
  };

  const updateSettings = async () => {
    if (!selectedVehicle) return;
    if (user && 'isSandbox' in user && user.isSandbox) {
      // Sync settings updates with server sandbox API
      fetch(`/api/sandbox/vehicles/${selectedVehicle}/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parkedMode, iceEnabled, medicalInfo, emergencyContact })
      }).catch(err => console.warn(err));

      const stored = localStorage.getItem("sandbox_vehicles") || "[]";
      const parsed = JSON.parse(stored);
      const updated = parsed.map((v: any) => {
        if (v.id === selectedVehicle) {
          return {
            ...v,
            parkedMode,
            iceInfo: {
              enabled: iceEnabled,
              medicalInfo,
              emergencyContact
            }
          };
        }
        return v;
      });
      localStorage.setItem("sandbox_vehicles", JSON.stringify(updated));
      window.dispatchEvent(new Event("sandbox-db-change"));
      setShowSettings(false);
    } else {
      try {
        await setDoc(doc(db, "vehicles", selectedVehicle), {
          parkedMode,
          iceInfo: {
            enabled: iceEnabled,
            medicalInfo,
            emergencyContact
          }
        }, { merge: true });
        setShowSettings(false);
      } catch (err) {
        console.error(err);
      }
    }
  };

  const registerVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!plate || !phone) return;
    setRegistering(true);

    if (user && 'isSandbox' in user && user.isSandbox) {
      const stored = localStorage.getItem("sandbox_vehicles") || "[]";
      const parsed = JSON.parse(stored);
      const newId = "tag-" + Math.random().toString(36).substr(2, 9);
      const newVehicle = {
        id: newId,
        plateNumber: plate.toUpperCase(),
        ownerUid: user.uid,
        ownerEmail: user.email,
        ownerPhone: phone, 
        parkedMode: false,
        points: 0,
        iceInfo: { enabled: false, medicalInfo: "", emergencyContact: "" },
        permitInfo: { isValid: false, zone: "", expiry: "" },
        serviceHistory: [],
        createdAt: new Date().toISOString()
      };

      // Sync and register sandbox tag with server
      fetch('/api/sandbox/vehicles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newVehicle)
      }).catch(err => console.warn(err));

      parsed.push(newVehicle);
      localStorage.setItem("sandbox_vehicles", JSON.stringify(parsed));
      window.dispatchEvent(new Event("sandbox-db-change"));
      setPlate("");
      setPhone("");
      setRegistering(false);
    } else {
      try {
        const newVehicleRef = doc(collection(db, "vehicles"));
        await setDoc(newVehicleRef, {
          plateNumber: plate.toUpperCase(),
          ownerUid: user.uid,
          ownerEmail: user.email,
          ownerPhone: phone, 
          parkedMode: false,
          points: 0,
          iceInfo: { enabled: false, medicalInfo: "", emergencyContact: "" },
          permitInfo: { isValid: false, zone: "", expiry: "" },
          serviceHistory: [],
          createdAt: serverTimestamp()
        });
        setPlate("");
        setPhone("");
      } catch (err) {
        console.error(err);
      } finally {
        setRegistering(false);
      }
    }
  };

  if (loading) return <div className="p-8 text-center font-black">LOADING DASHBOARD...</div>;

  return (
    <div className="max-w-4xl mx-auto p-6">
      <div className="grid md:grid-cols-2 gap-8">
        {/* Left: Registration & List */}
        <div className="space-y-8">
          <section>
            <h2 className="text-2xl font-black mb-4 flex items-center gap-2">
              <Car className="w-6 h-6" /> REGISTER VEHICLE
            </h2>
            <form onSubmit={registerVehicle} className="bg-white border-4 border-black p-6 shadow-[8px_8px_0px_0px_rgba(0,0,0,1)] space-y-4">
              <div>
                <label className="block text-xs font-black uppercase mb-1">Plate Number</label>
                <input 
                  value={plate}
                  onChange={(e) => setPlate(e.target.value)}
                  placeholder="ABC-1234"
                  className="w-full border-4 border-black p-2 font-bold uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-black uppercase mb-1">Notification Email</label>
                <input 
                  value={user.email || ""}
                  disabled
                  className="w-full border-4 border-black p-2 font-bold bg-gray-100 cursor-not-allowed"
                />
                <p className="text-[10px] font-bold text-gray-400 mt-1">Alerts will be sent to your Google email.</p>
              </div>
              <div>
                <label className="block text-xs font-black uppercase mb-1">Phone Number (For SMS Alerts)</label>
                <input 
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+1 234 567 890"
                  className="w-full border-4 border-black p-2 font-bold"
                />
              </div>
              <button 
                type="submit"
                disabled={registering}
                className="w-full bg-black text-yellow-400 py-3 font-black hover:bg-gray-900 transition-colors flex justify-center items-center gap-2"
              >
                {registering ? <Loader2 className="animate-spin" /> : "CREATE SMART TAG"}
              </button>
            </form>
          </section>

          <section>
            <h2 className="text-2xl font-black mb-4 flex items-center gap-2">
              <QrCode className="w-6 h-6" /> YOUR VEHICLES
            </h2>
            <div className="space-y-4">
              {vehicles.length === 0 && <p className="text-gray-500 font-bold italic">No vehicles registered yet.</p>}
              {vehicles.map(v => (
                <div 
                  key={v.id}
                  onClick={() => setSelectedVehicle(v.id)}
                  className={cn(
                    "bg-white border-4 border-black p-4 cursor-pointer transition-all flex justify-between items-center",
                    selectedVehicle === v.id ? "bg-yellow-100 border-yellow-600 -translate-y-1 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]" : "hover:bg-gray-50"
                  )}
                >
                  <div>
                    <h3 className="text-xl font-black">{v.plateNumber}</h3>
                    <p className="text-xs font-bold text-gray-500">ID: {v.id}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button 
                      onClick={(e) => deleteVehicle(v.id, e)}
                      className={cn(
                        "p-2 transition-all rounded-sm font-black text-[10px] uppercase",
                        confirmDeleteId === v.id ? "bg-red-600 text-white" : "text-gray-400 hover:text-red-600"
                      )}
                      title="Delete Vehicle"
                    >
                      {confirmDeleteId === v.id ? "Confirm?" : <Trash2 className="w-5 h-5" />}
                    </button>
                    <QrCode className="w-6 h-6 opacity-30" />
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Right: Details & Logs */}
        <div className="space-y-8">
          {selectedVehicle ? (
            <>
              <section className="bg-black text-yellow-400 p-8 border-4 border-yellow-400 flex flex-col items-center text-center relative">
                <div className="absolute top-4 right-4 flex gap-2">
                  <button 
                    onClick={() => setShowSettings(!showSettings)}
                    className="bg-yellow-400 text-black p-2 rounded-sm hover:bg-yellow-300"
                  >
                    <Shield className="w-4 h-4" />
                  </button>
                </div>

                <div className="mb-4 flex items-center gap-4">
                  <h3 className="text-xl font-black">YOUR SMART TAG</h3>
                  <div className="bg-yellow-400 text-black px-2 py-1 text-[10px] font-black rounded-sm flex items-center gap-1">
                    <History className="w-3 h-3" /> {currentVehicle?.points || 0} REWARDS
                  </div>
                </div>

                <AnimatePresence>
                  {showSettings ? (
                    <motion.div 
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      className="w-full bg-white text-black p-6 border-4 border-black text-left space-y-4"
                    >
                      <h4 className="font-black uppercase italic border-b-2 border-black pb-2">Vehicle Settings</h4>
                      
                      <div className="flex items-center justify-between">
                        <label className="font-bold text-sm">Parked Mode (High Security)</label>
                        <input 
                          type="checkbox" 
                          checked={parkedMode} 
                          onChange={(e) => setParkedMode(e.target.checked)}
                          className="w-6 h-6 accent-black"
                        />
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="font-bold text-sm">Enable ICE (Emergency Info)</label>
                          <input 
                            type="checkbox" 
                            checked={iceEnabled} 
                            onChange={(e) => setIceEnabled(e.target.checked)}
                            className="w-6 h-6 accent-black"
                          />
                        </div>
                        {iceEnabled && (
                          <div className="space-y-2 pl-4 border-l-4 border-red-600">
                            <input 
                              placeholder="Medical Info (e.g. Blood Type O+)" 
                              value={medicalInfo}
                              onChange={(e) => setMedicalInfo(e.target.value)}
                              className="w-full border-2 border-black p-2 text-xs font-bold"
                            />
                            <input 
                              placeholder="Emergency Contact Phone" 
                              value={emergencyContact}
                              onChange={(e) => setEmergencyContact(e.target.value)}
                              className="w-full border-2 border-black p-2 text-xs font-bold"
                            />
                          </div>
                        )}
                      </div>

                      <button 
                        onClick={updateSettings}
                        className="w-full bg-black text-yellow-400 py-2 font-black text-sm uppercase"
                      >
                        SAVE SETTINGS
                      </button>
                    </motion.div>
                  ) : (
                    <>
                      <div className="bg-white p-4 mb-4">
                        <QRCodeSVG 
                          value={`${window.location.origin}/scan/${selectedVehicle}`} 
                          size={200}
                          level="H"
                        />
                      </div>
                      <p className="text-xs font-bold mb-4 opacity-70">Print this QR and place it on your windshield.</p>
                      <div className="flex gap-2">
                        <button 
                          onClick={() => window.print()}
                          className="bg-yellow-400 text-black px-6 py-2 font-black rounded-sm hover:bg-yellow-300"
                        >
                          PRINT TAG
                        </button>
                        {currentVehicle?.parkedMode && (
                          <div className="bg-red-600 text-white px-4 py-2 font-black rounded-sm flex items-center gap-2 animate-pulse">
                            <Shield className="w-4 h-4" /> SECURE
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </AnimatePresence>
              </section>

              <section>
                <h2 className="text-2xl font-black mb-4 flex items-center gap-2">
                  <History className="w-6 h-6" /> ACTIVITY LOG
                </h2>
                <div className="space-y-3 max-h-[400px] overflow-y-auto pr-2">
                  {messages.length === 0 && <p className="text-gray-500 font-bold italic">No messages yet.</p>}
                  {messages.map(m => (
                    <div key={m.id} className={cn(
                      "bg-white border-2 border-black p-3",
                      m.type === 'call_request' && "border-red-500 bg-red-50 animate-pulse"
                    )}>
                      <div className="flex justify-between items-start mb-1">
                        <span className={cn(
                          "text-[10px] font-black uppercase px-1.5 py-0.5",
                          m.type === 'call_request' ? "bg-red-600 text-white" : "bg-black text-yellow-400"
                        )}>
                          {m.type === 'call_request' ? "EMERGENCY CALL" : m.type}
                        </span>
                        <span className="text-[10px] font-bold text-gray-400">
                          {m.createdAt?.toDate().toLocaleString()}
                        </span>
                      </div>
                      <p className={cn("text-sm font-bold leading-tight", m.type === 'call_request' && "text-red-700")}>
                        {m.content}
                      </p>
                      {m.type === 'call_request' && (
                        <button 
                          onClick={() => {
                            setCalling(m.id);
                            setTimeout(() => setCalling(null), 5000);
                          }}
                          disabled={calling === m.id}
                          className="mt-2 w-full bg-red-600 text-white text-[10px] font-black py-1 rounded-sm flex items-center justify-center gap-1 hover:bg-red-700 disabled:opacity-50"
                        >
                          {calling === m.id ? (
                            <>
                              <Loader2 className="w-3 h-3 animate-spin" /> CONNECTING SECURE BRIDGE...
                            </>
                          ) : (
                            <>
                              <PhoneIncoming className="w-3 h-3" /> INITIATE SECURE CALL
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            </>
          ) : (
            <div className="h-full flex flex-col items-center justify-center border-4 border-dashed border-gray-300 p-12 text-center">
              <QrCode className="w-16 h-16 text-gray-200 mb-4" />
              <p className="font-black text-gray-300 uppercase">Select a vehicle to view its tag and logs</p>
            </div>
          )}
        </div>
      </div>

      {/* 🚀 Virtual Live Test Simulator Panel */}
      <div className="mt-12 border-4 border-black bg-yellow-50 p-6 md:p-8 shadow-[8px_8px_0px_0px_rgba(0,0,0,1)] text-black">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b-4 border-black pb-4 mb-6">
          <div>
            <div className="bg-black text-yellow-400 font-black text-[10px] px-2.5 py-1 uppercase inline-block mb-1.5 animate-pulse">
              REAL-TIME DISPATCH MONITOR
            </div>
            <h2 className="text-2xl md:text-3xl font-black uppercase flex items-center gap-2 tracking-tight leading-none">
              <Smartphone className="w-8 h-8 text-black" />
              INTEGRATED SMS & EMAIL GATEWAY SIMULATOR
            </h2>
          </div>
          <div className="flex items-center gap-2 bg-white border-2 border-black px-3 py-1 text-xs font-black uppercase">
            <span className="flex h-2.5 w-2.5 relative">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-green-500"></span>
            </span>
            <span>Local Sandbox Standby</span>
          </div>
        </div>

        <div className="grid lg:grid-cols-12 gap-8">
          {/* Instructions and API secrets guide */}
          <div className="lg:col-span-4 space-y-6 flex flex-col justify-between">
            <div className="bg-white border-4 border-black p-5 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] h-full flex flex-col justify-between space-y-4">
              <div>
                <h3 className="text-lg font-black uppercase mb-2 flex items-center gap-1.5">
                  <Lightbulb className="w-5 h-5 text-yellow-500" />
                  NO TWILIO ACCOUNT REQUIRED FOR TESTING
                </h3>
                <p className="text-xs text-gray-600 font-bold leading-normal mb-4">
                  We have built a fully automated <strong>In-Memory Broadcast Simulator</strong>. When a scan triggers a complaint/safety alert, our backend intercepts it and routes a realistic simulated delivery down to your virtual phone here instantly!
                </p>
                
                <div className="space-y-2 text-xs font-bold bg-yellow-50 border-2 border-black p-3">
                  <div className="text-[9px] font-black uppercase text-gray-500 mb-1">CONNECTED NOTIFICATION TARGETS:</div>
                  {vehicles.length === 0 ? (
                    <div className="text-red-600 uppercase font-black">No Active Sandbox Targets</div>
                  ) : (
                    <div className="space-y-1">
                      {vehicles.map(v => (
                        <div key={v.id} className="flex justify-between items-center bg-white border border-black px-2 py-1 text-[11px]">
                          <span className="font-extrabold">{v.plateNumber}:</span>
                          <span className="font-mono text-gray-500">{v.ownerPhone || "+1 (555) 019-9922"}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="border-t-2 border-dashed border-gray-300 pt-4 mt-auto">
                <div className="bg-gray-100 border-2 border-black p-3 text-xs font-semibold leading-relaxed">
                  <div className="font-black uppercase flex items-center gap-1 mb-1 text-black text-[11px]">
                    <Wrench className="w-4 h-4 text-gray-700" /> WANT REAL SMS TO YOUR PHYSICAL CELLPHONE?
                  </div>
                  Our code has completely pre-wired the official Twilio API client! If you decide to go live:
                  <ol className="list-decimal list-inside font-bold text-gray-700 mt-2 space-y-1 text-[10px]">
                    <li>Get free credentials at <a href="https://twilio.com" target="_blank" rel="noreferrer" className="underline font-extrabold text-blue-600">twilio.com</a></li>
                    <li>Add these variables under <strong>Secrets</strong> settings in AI Studio:</li>
                  </ol>
                  <ul className="list-disc list-inside font-mono text-[9px] text-gray-800 bg-white p-1.5 border border-gray-300 mt-2 space-y-0.5">
                    <li>TWILIO_ACCOUNT_SID</li>
                    <li>TWILIO_AUTH_TOKEN</li>
                    <li>TWILIO_PHONE_NUMBER</li>
                  </ul>
                  <p className="text-[9px] text-gray-500 mt-1.5 italic">When provided, alerts will automatically transition to real SMS text delivery securely!</p>
                </div>
              </div>
            </div>
          </div>

          {/* Virtual Mobile Smartphone */}
          <div className="lg:col-span-4 flex justify-center">
            {/* Phone Container */}
            <div className="w-full max-w-[310px] h-[540px] bg-gray-950 border-[8px] border-black rounded-[36px] shadow-[8px_8px_0px_0px_rgba(0,0,0,1)] relative flex flex-col overflow-hidden select-none">
              {/* Notch */}
              <div className="absolute top-0 left-1/2 transform -translate-x-1/2 w-28 h-5 bg-black rounded-b-xl z-20 flex items-center justify-center">
                <div className="w-12 h-1 bg-gray-800 rounded-full"></div>
              </div>

              {/* Status Bar */}
              <div className="h-8 bg-gray-950 text-white flex justify-between items-end px-5 pb-0.5 text-[9px] font-bold z-10 select-none">
                <span>09:41</span>
                <div className="flex items-center gap-1">
                  <span className="text-[8px] tracking-widest text-green-400">● 5G LTE</span>
                  <div className="w-4 h-2 border border-white rounded-2xs px-0.5 flex items-center">
                    <div className="w-2 h-full bg-white rounded-4xs"></div>
                  </div>
                </div>
              </div>

              {/* Chat Viewport */}
              <div className="flex-1 bg-gray-100 flex flex-col p-3 pt-4 overflow-y-auto space-y-3 font-sans">
                <div className="text-center">
                  <div className="bg-yellow-200 border border-black text-black px-2.5 py-0.5 text-[8.5px] font-black tracking-widest inline-block uppercase rounded-full">
                    MOCK TELEPHONE RECEIVER
                  </div>
                </div>

                {/* List SMSes */}
                {notifications.filter(n => n.medium === 'sms').length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center text-gray-400 p-5 border-2 border-dashed border-gray-300 rounded-xl my-2">
                    <Smartphone className="w-8 h-8 opacity-20 mb-2" />
                    <p className="text-[11px] font-black uppercase text-gray-500">Standby for SMS...</p>
                    <p className="text-[9px] leading-tight text-gray-400 mt-1 font-bold">
                      Scan a windshield QR tag (or scan demo-tag) on any device and submit an issue. SMS simulations will instantly buzz onto this cellular simulator!
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {notifications.filter(n => n.medium === 'sms').slice(0, 10).map((notif) => (
                      <div key={notif.id} className="space-y-0.5">
                        <div className="text-[8px] font-black text-center text-gray-400 uppercase mt-1">
                          {new Date(notif.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                        </div>
                        <div className="flex flex-col items-end">
                          <span className="text-[8px] font-black text-gray-400 mr-1.5 uppercase">MESSAGE FOR: {notif.ownerPhone}</span>
                          <div className="w-full bg-black text-yellow-400 p-3 shadow-sm border-2 border-black rounded-xl rounded-tr-xs text-[11px] font-semibold leading-snug">
                            <span className="font-black block text-[8px] tracking-wider border-b border-yellow-500/30 pb-0.5 mb-1.5 uppercase text-yellow-300">
                              ⚡ SMARTTAG OUTBOUND INTRUSION DETECTED
                            </span>
                            {notif.message}
                          </div>
                          <span className="text-[8px] font-black text-green-600 mt-0.5 flex items-center gap-1 uppercase mr-1">
                            <span className="w-1.5 h-1.5 bg-green-500 rounded-full inline-block animate-ping"></span>
                            {notif.status === 'simulated' ? "Simulated Carrier Handshake" : "Dispatched Real Twilio Server Carrier"}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* iOS Home Indicator Bar */}
              <div className="h-4 bg-gray-100 flex items-center justify-center border-t border-gray-200">
                <div className="w-20 h-1 bg-gray-400 rounded-full"></div>
              </div>
            </div>
          </div>

          {/* Virtual Email Mailbox */}
          <div className="lg:col-span-4 flex justify-center">
            {/* Desktop Mock Browser / Tablet Email Inbox */}
            <div className="w-full max-w-[310px] h-[540px] bg-white border-4 border-black shadow-[8px_8px_0px_0px_rgba(0,0,0,1)] flex flex-col overflow-hidden">
              {/* Browser bar */}
              <div className="h-8 bg-black text-white px-3 flex items-center gap-1 border-b-4 border-black select-none">
                <div className="w-2 h-2 rounded-full bg-red-500"></div>
                <div className="w-2 h-2 rounded-full bg-yellow-400"></div>
                <div className="w-2 h-2 rounded-full bg-green-500"></div>
                <div className="flex-1 bg-gray-900 text-[8px] font-black px-2 py-0.5 ml-2 uppercase truncate rounded-xs text-yellow-400 font-mono">
                  gateway-smtp-logs
                </div>
              </div>

              {/* Email Content */}
              <div className="flex-1 flex flex-col bg-gray-50 overflow-y-auto">
                <div className="bg-yellow-400 px-3 py-2 border-b-2 border-black flex justify-between items-center shadow-xs">
                  <span className="font-black text-[10px] uppercase tracking-wider flex items-center gap-1">
                    <Mail className="w-3.5 h-3.5 text-black" />
                    SMTP LIVE BROADCASTER
                  </span>
                  <span className="bg-black text-yellow-400 text-[8px] font-black px-1.5 py-0.2 uppercase rounded-xs">
                    SMTP: 465
                  </span>
                </div>

                {notifications.filter(n => n.medium === 'email').length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center text-gray-400 p-5 border-2 border-dashed border-gray-300 rounded-xl m-3 bg-white">
                    <Mail className="w-8 h-8 opacity-20 mb-2" />
                    <p className="text-[11px] font-black uppercase text-gray-500">SMTP Server Idle...</p>
                    <p className="text-[9px] leading-tight mt-1 font-bold">
                      When scan events happen, the server will output HTML mail headers and layout parameters into this SMTP listener instantly.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3 p-3 flex-1">
                    {notifications.filter(n => n.medium === 'email').slice(0, 5).map((notif) => (
                      <div key={notif.id} className="bg-white border-2 border-black p-3.5 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] text-[10px] space-y-2">
                        <div className="border-b-2 border-dashed border-gray-200 pb-1.5 space-y-0.5">
                          <div className="flex justify-between items-center">
                            <span className="font-extrabold text-gray-400 uppercase text-[8px]">OUTBOUND SMTP:</span>
                            <span className="text-[7.5px] font-black bg-black text-yellow-400 px-1 py-0.1 uppercase rounded-xs">
                              {notif.status === 'simulated' ? "SMTP SCRIPT SIMULATED" : "SMTP TRANSMITTED"}
                            </span>
                          </div>
                          <div><strong>Recipient:</strong> <span className="font-mono text-gray-600">{notif.ownerEmail}</span></div>
                          <div className="truncate"><strong>Subject:</strong> <span className="font-mono text-gray-600">[SmartTag Alert] {notif.type?.toUpperCase()}</span></div>
                          <div className="text-[8px] font-medium text-gray-400">Timestamp: {new Date(notif.createdAt).toLocaleString()}</div>
                        </div>
                        <div className="p-2 bg-yellow-50/50 border border-black/10 rounded-sm font-bold text-gray-700 leading-tight whitespace-pre-line text-[10.5px]">
                          <strong>Secure Text Body:</strong> {notif.message}
                          <div className="mt-2 text-[7.5px] border-t border-gray-200 pt-1 text-gray-400 italic">
                            HTML components & dashboard redirects were generated for custom priority delivery.
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const LandingPage = ({ onOpenAuth }: { onOpenAuth: () => void }) => (
  <div className="min-h-[80vh] flex flex-col items-center justify-center p-6 text-center">
    <motion.div 
      initial={{ y: 20, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      className="max-w-2xl"
    >
      <div className="inline-block bg-yellow-400 text-black px-4 py-1 font-black text-sm mb-6 transform -rotate-2">
        PRIVACY-FIRST VEHICLE CONTACT
      </div>
      <h1 className="text-6xl md:text-8xl font-black tracking-tighter leading-none mb-8 italic text-black">
        DON'T SHARE YOUR <span className="text-yellow-400 bg-black px-2">NUMBER</span>
      </h1>
      <p className="text-xl font-bold text-gray-600 mb-12 max-w-lg mx-auto leading-tight">
        Protect your privacy. Use a Smart Tag to let people contact you about your vehicle without ever seeing your phone number.
      </p>
      
      <div className="flex flex-col sm:flex-row gap-4 justify-center">
        <button 
          onClick={onOpenAuth}
          className="bg-black text-yellow-400 px-10 py-4 font-black text-xl shadow-[8px_8px_0px_0px_rgba(254,240,138,1)] hover:translate-x-1 hover:translate-y-1 hover:shadow-none transition-all cursor-pointer"
        >
          GET STARTED FREE
        </button>
        <Link 
          to="/scan/demo-tag"
          className="bg-white border-4 border-black px-10 py-4 font-black text-xl hover:bg-yellow-50 transition-all text-black"
        >
          VIEW DEMO
        </Link>
      </div>
    </motion.div>

    <div className="mt-24 grid grid-cols-1 md:grid-cols-3 gap-12 text-left max-w-5xl text-black">
      <Feature icon={<Shield />} title="Privacy First" desc="Your phone number is never exposed to the person scanning your tag." />
      <Feature icon={<MessageSquare />} title="AI Mediated" desc="Our AI filters spam and harassment before messages reach you." />
      <Feature icon={<AlertTriangle />} title="Instant Alerts" desc="Get notified immediately if your lights are on or if you're blocking someone." />
    </div>
  </div>
);

const Feature = ({ icon, title, desc }: { icon: any, title: string, desc: string }) => (
  <div className="space-y-3">
    <div className="bg-yellow-400 text-black w-12 h-12 flex items-center justify-center rounded-sm border-2 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]">
      {icon}
    </div>
    <h3 className="text-xl font-black uppercase italic">{title}</h3>
    <p className="font-bold text-gray-500 leading-snug">{desc}</p>
  </div>
);

export default function App() {
  const [user, setUser] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  
  // Custom auth overlay/modal flags
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  useEffect(() => {
    console.log("SMART TAG APP v1.2 - AUTH AUTOPILOT ENABLED");
    const localUser = localStorage.getItem("sandbox_user");
    if (localUser) {
      setUser(JSON.parse(localUser));
      setLoading(false);
    } else {
      const unsubscribe = onAuthStateChanged(auth, (u) => {
        setUser(u);
        setLoading(false);
      });
      return unsubscribe;
    }
  }, []);

  const handleOpenAuth = () => {
    setAuthError(null);
    setShowAuthModal(true);
  };

  const handleSignOut = async () => {
    localStorage.removeItem("sandbox_user");
    try {
      await signOut(auth);
    } catch (e) {
      console.warn("Sign out err:", e);
    }
    setUser(null);
  };

  const handleGoogleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const provider = new GoogleAuthProvider();
      const result = await signInWithPopup(auth, provider);
      setUser(result.user);
      setShowAuthModal(false);
    } catch (error: any) {
      console.error("Live login failed:", error);
      if (error && (error.code === "auth/unauthorized-domain" || error.message?.includes("unauthorized-domain"))) {
        setAuthError(
          `UNAUTHORIZED DOMAIN: Firebase Authentication rejected this login because your active browser preview URL is not listed as an 'Authorized Domain' in your Firebase console.`
        );
      } else {
        setAuthError(error?.message || "Login failed. Please verify your credentials or use the Sandbox guest option.");
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSandboxSignIn = (providedEmail?: string) => {
    const email = providedEmail || "priyanshg753@gmail.com";
    const sandboxUser = {
      uid: "sandbox-uid-888",
      email: email,
      displayName: email.split("@")[0].toUpperCase() + " (SANDBOX)",
      isSandbox: true,
      emailVerified: true
    };
    localStorage.setItem("sandbox_user", JSON.stringify(sandboxUser));
    setUser(sandboxUser);
    setShowAuthModal(false);
    setAuthError(null);
  };

  if (loading) return (
    <div className="min-h-screen bg-white flex items-center justify-center">
      <Loader2 className="w-12 h-12 animate-spin text-yellow-400" />
    </div>
  );

  return (
    <Router>
      <div className="min-h-screen bg-white font-sans selection:bg-yellow-200 selection:text-black">
        <Navbar user={user} onOpenAuth={handleOpenAuth} onSignOut={handleSignOut} />
        <main className="pb-20">
          <Routes>
            <Route path="/" element={<LandingPage onOpenAuth={handleOpenAuth} />} />
            <Route path="/scan/:tagId" element={<ScannerLanding />} />
            <Route 
              path="/dashboard" 
              element={user ? <OwnerDashboard user={user} /> : <LandingPage onOpenAuth={handleOpenAuth} />} 
            />
          </Routes>
        </main>
        
        <footer className="bg-black text-yellow-400 p-8 border-t-4 border-yellow-400 text-center">
          <p className="font-black italic tracking-widest text-sm">SMART VEHICLE TAG &copy; 2026</p>
          <p className="text-[10px] font-bold opacity-50 mt-2">BUILT FOR PRIVACY & SAFETY</p>
        </footer>

        {/* Auth Selection & Assistance Modal */}
        <AnimatePresence>
          {showAuthModal && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
              <motion.div 
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="relative w-full max-w-lg bg-white border-4 border-black p-6 md:p-8 shadow-[12px_12px_0px_0px_rgba(0,0,0,1)] text-black font-sans"
              >
                <button 
                  onClick={() => { setShowAuthModal(false); setAuthError(null); }}
                  className="absolute top-4 right-4 p-2 text-black hover:text-red-600 transition-colors border-2 border-black bg-yellow-400 hover:bg-yellow-300 font-black cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>

                <div className="flex items-center gap-3 mb-6">
                  <Shield className="w-8 h-8 fill-yellow-400 text-black animate-pulse" />
                  <h2 className="text-3xl font-black tracking-tight uppercase italic text-black select-none mr-2">
                    SECURE LOGIN
                  </h2>
                </div>

                <p className="font-bold text-gray-600 mb-6 leading-relaxed">
                  Choose your login method below to access your vehicle registry and print your custom QR codes.
                </p>

                <div className="space-y-4">
                  {/* Google Sign-In Option */}
                  <button
                    onClick={handleGoogleSignIn}
                    disabled={authLoading}
                    className="w-full flex items-center justify-center gap-3 bg-black text-yellow-400 py-4 px-6 font-black text-lg border-4 border-black shadow-[4px_4px_0px_0px_rgba(234,179,8,1)] hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-none transition-all cursor-pointer disabled:opacity-50"
                  >
                    {authLoading ? (
                      <>
                        <Loader2 className="w-5 h-5 animate-spin" /> SECURING POPUP...
                      </>
                    ) : (
                      <>
                        <img src="https://www.svgrepo.com/show/355037/google.svg" className="w-5 h-5" referrerPolicy="no-referrer" alt="" />
                        LOG IN WITH GOOGLE
                      </>
                    )}
                  </button>

                  {/* Sandbox Developer Bypass Option */}
                  <div className="relative border-4 border-yellow-400 bg-yellow-50 p-6 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] text-left">
                    <span className="absolute -top-3 left-4 bg-yellow-400 text-black px-2 py-0.5 text-[10px] font-black uppercase italic border border-black">
                      RECOMMENDED PREVIEW BYPASS
                    </span>
                    <p className="text-xs font-bold text-yellow-900 mb-4 leading-relaxed">
                      Skip Google domain requirements in preview! Log in instantly using your personal sandbox session with full database local simulation.
                    </p>
                    <button
                      onClick={() => handleSandboxSignIn("priyanshg753@gmail.com")}
                      className="w-full bg-yellow-400 text-black py-2.5 px-4 font-black border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none transition-all cursor-pointer text-sm"
                    >
                      1-CLICK SANDBOX GUEST ACCESS
                    </button>
                  </div>
                </div>

                {/* Error Message Panel & Step by Step Guide */}
                {authError && (
                  <motion.div 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="mt-6 border-4 border-red-600 bg-red-50 p-4 text-red-900 text-left font-sans animate-fade-in"
                  >
                    <div className="flex items-center gap-2 text-red-700 font-black mb-2 uppercase text-sm">
                      <AlertTriangle className="w-5 h-5" />
                      Auth Configuration Assist
                    </div>
                    <p className="text-xs font-bold leading-relaxed mb-4">
                      {authError}
                    </p>

                    <div className="border-t border-red-200 pt-3 space-y-2">
                      <p className="text-[11px] font-black uppercase tracking-wider text-red-800">
                        How to authorize this preview domain:
                      </p>
                      <ol className="text-[11px] list-decimal list-inside space-y-1 font-semibold text-red-950">
                        <li>
                          Open your <a href={`https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`} target="_blank" rel="noopener noreferrer" className="underline font-bold text-red-700 hover:text-red-900">Firebase Auth Console</a>.
                        </li>
                        <li>
                          Navigate to the <strong>Settings</strong> tab &gt; <strong>Authorized domains</strong>.
                        </li>
                        <li>
                          Click <strong>Add domain</strong> and authorize this frame domain:
                          <div className="bg-black/10 text-black p-1.5 font-mono text-[9px] rounded-sm mt-1 select-all break-all border border-black/10 text-xs">
                            {window.location.hostname}
                          </div>
                        </li>
                      </ol>
                      <p className="text-[10px] italic font-semibold pt-1 text-red-800">
                        Note: The 1-Click Sandbox Guest Access bypasses this error completely and lets you test immediately!
                      </p>
                    </div>
                  </motion.div>
                )}
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    </Router>
  );
}
