import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import { Resend } from 'resend';
import twilio from 'twilio';
import { GoogleGenAI, Type } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;

const twilioClient = (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) 
  ? twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN) 
  : null;

const ai = process.env.GEMINI_API_KEY ? new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    }
  }
}) : null;

// In-Memory Sandbox Storage
interface SandboxVehicle {
  id: string;
  plateNumber: string;
  ownerUid: string;
  ownerEmail: string;
  ownerPhone: string;
  parkedMode: boolean;
  points: number;
  iceInfo: {
    enabled: boolean;
    medicalInfo: string;
    emergencyContact: string;
  };
  permitInfo: {
    isValid: boolean;
    zone: string;
    expiry: string;
  };
  createdAt: string;
}

interface SandboxMessage {
  id: string;
  vehicleId: string;
  type: string;
  content: string;
  originalContent?: string;
  translation?: string;
  status: string;
  createdAt: string;
  damageAnalysis?: string;
  imageUrl?: string;
}

const sandboxVehicles: SandboxVehicle[] = [
  {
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
  }
];

const sandboxMessages: Record<string, SandboxMessage[]> = {
  "demo-tag": [
    {
      id: "msg-1",
      vehicleId: "demo-tag",
      type: "lights",
      content: "Your vehicle's headlights appear to be left on.",
      createdAt: new Date(Date.now() - 3600000).toISOString(),
      status: "sent"
    },
    {
      id: "msg-2",
      vehicleId: "demo-tag",
      type: "blocking",
      content: "Your vehicle is blocking the library exit ramp.",
      createdAt: new Date(Date.now() - 7200000).toISOString(),
      status: "sent"
    }
  ]
};

// Notification database for sandbox simulator
interface SandboxNotification {
  id: string;
  vehicleId: string;
  type: string;
  message: string;
  ownerEmail: string;
  ownerPhone: string;
  medium: 'sms' | 'email';
  status: 'sent' | 'simulated' | 'failed';
  error?: string;
  createdAt: string;
}

const sandboxNotifications: SandboxNotification[] = [];

async function startServer() {
  const app = express();
  const PORT = process.env.PORT || 3000;

  // Set payload size limits to support base64 image uploads for AI damage analysis
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ limit: '10mb', extended: true }));

  // API routes
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  // Sandbox REST endpoints (Synchronizes device testing with dashboard)
  app.get("/api/sandbox/notifications", (req, res) => {
    res.json(sandboxNotifications);
  });

  app.get("/api/sandbox/vehicles", (req, res) => {
    res.json(sandboxVehicles);
  });

  app.get("/api/sandbox/vehicles/:tagId", (req, res) => {
    const vehicle = sandboxVehicles.find(v => v.id === req.params.tagId);
    if (vehicle) {
      res.json(vehicle);
    } else {
      res.status(404).json({ error: "Vehicle not found" });
    }
  });

  app.post("/api/sandbox/vehicles", (req, res) => {
    const { id, plateNumber, ownerUid, ownerEmail, ownerPhone } = req.body;
    const newVehicle: SandboxVehicle = {
      id: id || "tag-" + Math.random().toString(36).substr(2, 9),
      plateNumber: (plateNumber || "DEMO-PLATE").toUpperCase(),
      ownerUid: ownerUid || "sandbox-uid-888",
      ownerEmail: ownerEmail || "sandbox-tester@example.com",
      ownerPhone: ownerPhone || "",
      parkedMode: false,
      points: 0,
      iceInfo: { enabled: false, medicalInfo: "", emergencyContact: "" },
      permitInfo: { isValid: false, zone: "", expiry: "" },
      createdAt: new Date().toISOString()
    };
    sandboxVehicles.push(newVehicle);
    res.status(201).json(newVehicle);
  });

  app.post("/api/sandbox/vehicles/:tagId/settings", (req, res) => {
    const { parkedMode, iceEnabled, medicalInfo, emergencyContact } = req.body;
    const idx = sandboxVehicles.findIndex(v => v.id === req.params.tagId);
    if (idx !== -1) {
      sandboxVehicles[idx].parkedMode = !!parkedMode;
      sandboxVehicles[idx].iceInfo = {
        enabled: !!iceEnabled,
        medicalInfo: medicalInfo || "",
        emergencyContact: emergencyContact || ""
      };
      res.json(sandboxVehicles[idx]);
    } else {
      res.status(404).json({ error: "Vehicle not found" });
    }
  });

  app.delete("/api/sandbox/vehicles/:tagId", (req, res) => {
    const idx = sandboxVehicles.findIndex(v => v.id === req.params.tagId);
    if (idx !== -1) {
      sandboxVehicles.splice(idx, 1);
      delete sandboxMessages[req.params.tagId];
      res.json({ success: true });
    } else {
      res.status(404).json({ error: "Vehicle not found" });
    }
  });

  app.get("/api/sandbox/vehicles/:tagId/messages", (req, res) => {
    res.json(sandboxMessages[req.params.tagId] || []);
  });

  app.post("/api/sandbox/vehicles/:tagId/messages", (req, res) => {
    const { type, content, originalContent, translation, damageAnalysis, imageUrl } = req.body;
    const tagId = req.params.tagId;
    
    const newMsg: SandboxMessage = {
      id: "msg-" + Math.random().toString(36).substr(2, 9),
      vehicleId: tagId,
      type,
      content,
      originalContent,
      translation,
      status: "sent",
      createdAt: new Date().toISOString(),
      damageAnalysis,
      imageUrl
    };

    if (!sandboxMessages[tagId]) {
      sandboxMessages[tagId] = [];
    }
    sandboxMessages[tagId].unshift(newMsg);

    // Actively reward points to sandbox vehicle
    const vehicle = sandboxVehicles.find(v => v.id === tagId);
    if (vehicle && ['blocking', 'lights', 'window', 'damage'].includes(type)) {
      vehicle.points = (vehicle.points || 0) + 10;
    }

    res.status(201).json(newMsg);
  });

  // AI Route: Analyze messages for safety and spam filtering
  app.post("/api/analyze-message", async (req, res) => {
    const { message, targetLang = "English" } = req.body;
    if (!ai) {
      return res.json({ isValid: true, cleanedMessage: message });
    }
    try {
      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: `Analyze this message sent to a vehicle owner: "${message}". 
        1. Check if it's spam, harassment, or invalid.
        2. If valid, summarize it into a clean, urgent notification tone.
        3. Translate the final message to ${targetLang} if it's in a different language.
        4. If invalid, explain why.`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              isValid: { type: Type.BOOLEAN },
              cleanedMessage: { type: Type.STRING },
              translation: { type: Type.STRING },
              reason: { type: Type.STRING }
            },
            required: ["isValid", "cleanedMessage"]
          }
        }
      });

      const text = response.text || "{}";
      res.json(JSON.parse(text));
    } catch (error) {
      console.error("AI Analysis failed:", error);
      res.json({ isValid: true, cleanedMessage: message });
    }
  });

  // AI Route: Analyze vehicle damage pictures
  app.post("/api/analyze-damage", async (req, res) => {
    const { imageData } = req.body;
    if (!ai) {
      return res.json({ severity: "Unknown", report: "AI not configured on server." });
    }
    try {
      const base64Data = imageData.split(',')[1];
      const mimeType = imageData.split(';')[0].split(':')[1] || "image/jpeg";

      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: [
          { text: "Analyze this image of vehicle damage. Provide a preliminary report including: 1. Estimated severity (Low/Medium/High), 2. Affected parts, 3. Suggested next steps for insurance." },
          { inlineData: { data: base64Data, mimeType: mimeType } }
        ],
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              severity: { type: Type.STRING },
              report: { type: Type.STRING },
              parts: { type: Type.ARRAY, items: { type: Type.STRING } }
            },
            required: ["severity", "report"]
          }
        }
      });

      const text = response.text || "{}";
      res.json(JSON.parse(text));
    } catch (error) {
      console.error("Damage analysis failed:", error);
      res.json({ severity: "Unknown", report: "Could not analyze image." });
    }
  });

  // Notification endpoint (SMS + Email)
  app.post("/api/notify", async (req, res) => {
    let { vehicleId, type, message, ownerEmail, ownerPhone } = req.body;
    
    // Auto-resolve contact details from sandbox store if possible
    if (vehicleId && (!ownerEmail || !ownerPhone)) {
      const parentVehicle = sandboxVehicles.find(v => v.id === vehicleId);
      if (parentVehicle) {
        if (!ownerEmail) ownerEmail = parentVehicle.ownerEmail;
        if (!ownerPhone) ownerPhone = parentVehicle.ownerPhone;
      }
    }

    console.log(`\n--- [NOTIFICATION TRIGGERED] ---`);
    console.log(`To Vehicle: ${vehicleId}`);
    console.log(`Type: ${type}`);
    console.log(`Message: ${message}`);
    console.log(`Owner Email: ${ownerEmail}`);
    console.log(`Owner Phone: ${ownerPhone}`);

    let emailSent = false;
    let smsSent = false;
    let emailError = null;
    let smsError = null;

    // 1. Handle Email via Resend
    if (resend && ownerEmail) {
      try {
        const { data, error } = await resend.emails.send({
          from: 'SmartTag <onboarding@resend.dev>',
          to: [ownerEmail],
          subject: `[SmartTag Alert] ${type.toUpperCase()}: ${vehicleId}`,
          html: `
            <div style="font-family: sans-serif; padding: 20px; border: 4px solid black; background: #fef08a;">
              <h1 style="text-transform: uppercase; font-weight: 900; margin-bottom: 10px;">Vehicle Alert</h1>
              <p style="font-size: 18px; font-weight: bold;">${message}</p>
              <hr style="border: 1px solid black;" />
              <p style="font-size: 12px; font-weight: bold; text-transform: uppercase; opacity: 0.6;">
                Vehicle ID: ${vehicleId} | Type: ${type}
              </p>
              <a href="${process.env.APP_URL}/dashboard" style="display: inline-block; background: black; color: #fef08a; padding: 10px 20px; text-decoration: none; font-weight: 900; margin-top: 20px;">
                VIEW DASHBOARD
              </a>
            </div>
          `
        });

        if (error) {
          emailError = error;
          console.error("Resend Error:", error);
        } else {
          emailSent = true;
          console.log("Email sent successfully via Resend:", data?.id);
        }
      } catch (err) {
        emailError = err;
        console.error("Failed to send email:", err);
      }
    }

    // 2. Handle SMS via Twilio
    if (twilioClient && ownerPhone && process.env.TWILIO_PHONE_NUMBER) {
      try {
        const smsResponse = await twilioClient.messages.create({
          body: `[SmartTag Alert] ${type.toUpperCase()}: ${message}`,
          from: process.env.TWILIO_PHONE_NUMBER,
          to: ownerPhone
        });
        smsSent = true;
        console.log("SMS sent successfully via Twilio:", smsResponse.sid);
      } catch (err) {
        smsError = err;
        console.error("Twilio Error:", err);
      }
    }

    if (!resend && !twilioClient) {
      console.log("[MOCK] No API Keys configured. Logging to console only.");
    }
    
    // Save to sandbox dispatches collection for UI virtual logs (Phone + Email simulator dashboard)
    if (ownerEmail) {
      sandboxNotifications.unshift({
        id: "notif-em-" + Math.random().toString(36).substr(2, 9),
        vehicleId: vehicleId || "UNKNOWN",
        type: type,
        message: message,
        ownerEmail: ownerEmail,
        ownerPhone: ownerPhone || "",
        medium: 'email',
        status: emailSent ? 'sent' : (resend ? 'failed' : 'simulated'),
        error: emailError ? String(emailError) : undefined,
        createdAt: new Date().toISOString()
      });
    }

    if (ownerPhone) {
      sandboxNotifications.unshift({
        id: "notif-sms-" + Math.random().toString(36).substr(2, 9),
        vehicleId: vehicleId || "UNKNOWN",
        type: type,
        message: message,
        ownerEmail: ownerEmail || "",
        ownerPhone: ownerPhone,
        medium: 'sms',
        status: smsSent ? 'sent' : (twilioClient ? 'failed' : 'simulated'),
        error: smsError ? String(smsError) : undefined,
        createdAt: new Date().toISOString()
      });
    }

    console.log(`--------------------------------\n`);
    
    res.json({ 
      success: true, 
      emailSent,
      smsSent,
      emailError,
      smsError,
      message: (emailSent || smsSent) ? "Notifications dispatched" : "Notifications logged to console (Mock)" 
    });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    console.log(`Serving static files from: ${distPath}`);
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      const indexPath = path.join(distPath, 'index.html');
      res.sendFile(indexPath, (err) => {
        if (err) {
          console.error("Error sending index.html:", err);
          res.status(500).send("Build files missing. Please check if 'npm run build' succeeded.");
        }
      });
    });
  }

  app.listen(Number(PORT), "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
