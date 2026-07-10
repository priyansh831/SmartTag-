export interface Vehicle {
  _id: string;
  qrId: string;
  make: string;
  model: string;
  licensePlate: string;
  ownerPhone: string;
  allowSms?: boolean;
  createdAt: string;
}

export interface Incident {
  _id: string;
  vehicleId: string;
  rawMessage: string;
  urgency: 'Critical' | 'Warning' | 'Info';
  aiSummary: string;
  actionRequired: boolean;
  recommendedNextStep: string;
  status: 'Open' | 'Resolved';
  createdAt: string;
}

export interface AnalyzeResponse {
  urgency: 'Critical' | 'Warning' | 'Info';
  summary: string;
  action_required: boolean;
  recommended_next_step: string;
}
