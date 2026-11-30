/**
 * Resilient Email Notification & Lead Service for Annapurnabasecamp.org
 * Directs all booking queries and customer inquiries to: subhash.link123@gmail.com
 */

import { supabase, isSupabaseConfigured } from '../lib/supabase';

const TARGET_EMAIL = 'subhash.link123@gmail.com';
const WEB3FORMS_ACCESS_KEY = import.meta.env.VITE_WEB3FORMS_ACCESS_KEY || 'd37f8747-2391-4410-afaf-8705e3984219';
const FORMSPREE_ENDPOINT = import.meta.env.VITE_FORMSPREE_ENDPOINT || '';
const FORMSUBMIT_ENDPOINT = `https://formsubmit.co/ajax/${TARGET_EMAIL}`;

export interface BookingEmailPayload {
  bookingCode: string;
  fullName: string;
  email: string;
  phone: string;
  nationality: string;
  tier: string;
  porterOption: string;
  groupSize: number;
  startDate: string;
  totalPrice: number;
  currency: string;
  heliReturn: boolean;
  gearRental: boolean;
  satelliteDevice: boolean;
  privateJeep: boolean;
  dietary?: string;
  specialRequests?: string;
  passportUrl?: string | null;
  insuranceUrl?: string | null;
}

export interface GeneralInquiryPayload {
  fullName: string;
  email: string;
  phone?: string;
  topic: string;
  message: string;
  preferredSeason?: string;
}

export interface EmailSendResult {
  success: boolean;
  message: string;
  fallbackMailtoUrl?: string;
}

/**
 * Helper to dispatch email with multi-service resilience and timeout abort
 */
async function dispatchEmailPayload(
  subject: string,
  replyTo: string,
  dataRecord: Record<string, string | number | boolean>
): Promise<{ success: boolean; error?: string }> {
  // 1. Priority 1: Web3Forms (if access key is configured)
  if (WEB3FORMS_ACCESS_KEY) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);

      const res = await fetch('https://api.web3forms.com/submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({
          access_key: WEB3FORMS_ACCESS_KEY,
          subject,
          from_name: 'Annapurna Base Camp Expedition Portal',
          replyto: replyTo,
          ...dataRecord
        }),
        signal: controller.signal
      });

      clearTimeout(timeoutId);
      const json = await res.json();
      if (json.success) {
        console.log('[EmailService] Dispatched via Web3Forms successfully');
        return { success: true };
      }
      console.warn('[EmailService] Web3Forms returned unsuccessful:', json);
    } catch (err) {
      console.warn('[EmailService] Web3Forms fetch failed:', err);
    }
  }

  // 2. Priority 2: Formspree (if custom endpoint configured)
  if (FORMSPREE_ENDPOINT) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);

      const res = await fetch(FORMSPREE_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({
          _subject: subject,
          _replyto: replyTo,
          ...dataRecord
        }),
        signal: controller.signal
      });

      clearTimeout(timeoutId);
      if (res.ok) {
        console.log('[EmailService] Dispatched via Formspree successfully');
        return { success: true };
      }
    } catch (err) {
      console.warn('[EmailService] Formspree fetch failed:', err);
    }
  }

  // 3. Priority 3: FormSubmit AJAX with short 5s timeout
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    const response = await fetch(FORMSUBMIT_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify({
        _subject: subject,
        _replyto: replyTo,
        _template: 'table',
        _captcha: 'false',
        ...dataRecord
      }),
      signal: controller.signal
    });

    clearTimeout(timeoutId);
    const result = await response.json();
    if (result.success === 'true' || result.success === true) {
      console.log('[EmailService] Dispatched via FormSubmit to', TARGET_EMAIL);
      return { success: true };
    }
    return { success: false, error: result.message || 'FormSubmit pending activation' };
  } catch (error) {
    console.warn('[EmailService] FormSubmit endpoint failed/timed out:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Network timeout'
    };
  }
}

/**
 * Sends an email notification when a booking / permit reservation is submitted on the website.
 */
export async function sendBookingNotificationEmail(
  data: BookingEmailPayload
): Promise<EmailSendResult> {
  const tierNames: Record<string, string> = {
    '3-star': '3-Star Alpine Explorer (Standard Teahouse)',
    '4-star': '4-Star Mountain Premier (Private 1:1 Porter)',
    '5-star': '5-Star Himalayan Sanctuary Luxury (Helicopter Descent)'
  };

  const subject = `🏔️ New ABC Booking [${data.bookingCode}] - ${data.fullName} (${data.groupSize} Pax, ${data.currency} ${data.totalPrice.toLocaleString()})`;

  const payloadData: Record<string, string | number | boolean> = {
    'Booking Reference Code': data.bookingCode,
    'Lead Trekker Name': data.fullName,
    'Trekker Email': data.email,
    'Trekker Phone / WhatsApp': data.phone,
    'Nationality': data.nationality,
    'Selected Package Tier': tierNames[data.tier] || data.tier,
    'Group Size': `${data.groupSize} ${data.groupSize === 1 ? 'Trekker' : 'Trekkers'}`,
    'Trek Start Date': data.startDate,
    'Porter Arrangement': data.porterOption,
    'Estimated Total Price': `${data.currency} ${data.totalPrice.toLocaleString()}`,
    'Helicopter Return': data.heliReturn ? 'YES (Requested)' : 'No (Standard Trail Descent)',
    'Rental Gear Bundle': data.gearRental ? 'YES (-20°C Sleeping Bag + Down Jacket)' : 'No',
    'Garmin InReach Satellite Device': data.satelliteDevice ? 'YES' : 'No',
    'Private 4x4 Jeep Transfer': data.privateJeep ? 'YES' : 'No',
    'Dietary Requirements': data.dietary || 'Standard Himalayan Full Board',
    'Special Requests': data.specialRequests || 'None specified',
    'Passport Document': data.passportUrl || 'Not uploaded during checkout',
    'Insurance Document': data.insuranceUrl || 'Not uploaded during checkout',
    'Submission Time': new Date().toLocaleString('en-US', { timeZone: 'Asia/Kathmandu' }) + ' (Nepal Time)',
    'Source Website': 'https://www.annapurnabasecamp.org'
  };

  const dispatchResult = await dispatchEmailPayload(subject, data.email, payloadData);

  // Generate mailto link as reliable fallback
  const mailtoBody = encodeURIComponent(
    `Booking Ref: ${data.bookingCode}\nLead Name: ${data.fullName}\nEmail: ${data.email}\nPhone: ${data.phone}\nTier: ${data.tier}\nGroup Size: ${data.groupSize}\nDate: ${data.startDate}\nTotal: ${data.currency} ${data.totalPrice}`
  );
  const fallbackMailtoUrl = `mailto:expedition@annapurnabasecamp.org?subject=${encodeURIComponent(subject)}&body=${mailtoBody}`;

  return {
    success: dispatchResult.success,
    message: dispatchResult.success ? 'Booking notification dispatched' : (dispatchResult.error || 'Email dispatch failed'),
    fallbackMailtoUrl
  };
}

/**
 * Sends an email notification when a general question / custom itinerary inquiry is submitted.
 * Also backs up the inquiry directly into Supabase database so no inquiry is ever lost!
 */
export async function sendGeneralInquiryEmail(
  data: GeneralInquiryPayload
): Promise<EmailSendResult> {
  // 1. Always back up into Supabase database
  if (isSupabaseConfigured) {
    try {
      const inqCode = `INQ-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
      await supabase.from('bookings').insert([{
        booking_code: inqCode,
        tier: '4-star',
        porter_option: 'standard-1-2',
        group_size: 1,
        start_date: new Date().toISOString().split('T')[0],
        heli_return: false,
        gear_rental: false,
        satellite_device: false,
        private_jeep: false,
        currency: 'USD',
        base_price: 0,
        add_on_price: 0,
        total_price: 0,
        payment_status: 'pending',
        expedition_status: 'inquiry',
        lead_name: data.fullName,
        lead_email: data.email,
        lead_phone: data.phone || '',
        lead_nationality: data.preferredSeason || 'Not specified',
        dietary_preferences: `Topic: ${data.topic}`,
        special_requests: data.message
      }]);
      console.log('[EmailService] Inquiry backed up into Supabase database.');
    } catch (dbErr) {
      console.warn('[EmailService] Supabase inquiry backup warning:', dbErr);
    }
  }

  const subject = `💬 New ABC Expedition Query: ${data.fullName} - "${data.topic}"`;

  const payloadData: Record<string, string | number | boolean> = {
    'Inquirer Name': data.fullName,
    'Reply-To Email': data.email,
    'Phone / WhatsApp': data.phone || 'Not provided',
    'Inquiry Subject / Topic': data.topic,
    'Preferred Travel Window': data.preferredSeason || 'Flexible',
    'Inquiry Message': data.message,
    'Submission Time': new Date().toLocaleString('en-US', { timeZone: 'Asia/Kathmandu' }) + ' (Nepal Time)',
    'Source Website': 'https://www.annapurnabasecamp.org'
  };

  const dispatchResult = await dispatchEmailPayload(subject, data.email, payloadData);

  const mailtoBody = encodeURIComponent(
    `Name: ${data.fullName}\nEmail: ${data.email}\nPhone: ${data.phone || 'N/A'}\nTopic: ${data.topic}\nSeason: ${data.preferredSeason || 'N/A'}\n\nMessage:\n${data.message}`
  );
  const fallbackMailtoUrl = `mailto:expedition@annapurnabasecamp.org?subject=${encodeURIComponent(subject)}&body=${mailtoBody}`;

  return {
    success: dispatchResult.success,
    message: dispatchResult.success ? 'Inquiry dispatched to Expedition Command' : (dispatchResult.error || 'Email dispatch failed'),
    fallbackMailtoUrl
  };
}
