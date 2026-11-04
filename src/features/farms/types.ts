export type Farm = {
  id: string;
  user_id: string;
  name: string;
  location: string | null;
  description: string | null;
  default_rate_per_kg: number;
  is_active: number;
  created_at: string;
};

export type FarmInput = { name: string; location?: string; description?: string; defaultRatePerKg?: number };

export type Season = {
  id: string;
  farm_id: string;
  name: string;
  start_date: string;
  end_date: string;
  is_active: number;
};

export type SeasonInput = { name: string; startDate: string; endDate: string };

export type Labourer = {
  id: string;
  full_name: string;
  mobile_number: string | null;
  joining_date: string;
  photo_uri: string | null;
  notes: string | null;
  is_active: number;
  farm_active: number;
  rate_override_paise: number | null;
};

export type LabourerInput = { fullName: string; mobileNumber?: string; joiningDate: string; photoUri?: string; notes?: string; rateOverride?: number };
