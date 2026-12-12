import React from 'react';

/**
 * Official Brand SVG Logos for LOOMA Connections Hub
 */

export function LoomaLogo({ className = "w-7 h-7" }) {
  return (
    <div className={`${className} rounded-xl bg-emerald-600 text-white flex items-center justify-center font-display font-black text-sm shadow-xs shrink-0 select-none`}>
      L
    </div>
  );
}

export function ShopifyLogo({ className = "w-7 h-7" }) {
  return (
    <svg className={className} viewBox="0 0 109 123" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="Shopify Logo">
      <path d="M78.85 18.06c-.32-.23-.74-.27-1.1-.11-.35.16-7.85 3.59-15.65 7.16-1.57-4.43-4.14-8.63-8.08-11.45C49.9 10.72 44.5 9.77 39.52 11.2c-4.49 1.28-7.9 4.31-9.87 8.52-1.39 2.97-1.89 6.27-1.48 9.53l-14.77 4.54c-1.04.32-1.74 1.27-1.72 2.36.25 15.64 10.37 66.86 16.31 82.26.44 1.13 1.5 1.88 2.71 1.9h.33c.96-.05 18.89-1.28 35.8-2.42 16.92 1.14 34.85 2.37 35.8 2.42h.33c1.21-.02 2.27-.77 2.71-1.9 5.94-15.4 16.06-66.62 16.31-82.26.02-1.09-.68-2.04-1.72-2.36l-43.16-13.25zM48.88 22.8c2.97-2.61 7.15-3.3 11.19-2.02.68.22 1.34.5 1.97.84-2.73 3.63-6.17 9.87-8.04 15.62l-7.39 2.27c.43-6.3 1.05-13.9 2.27-16.71z" fill="#95BF47"/>
      <path d="M77.75 17.95l-43.16 13.25c-1.04.32-1.74 1.27-1.72 2.36.25 15.64 10.37 66.86 16.31 82.26.44 1.13 1.5 1.88 2.71 1.9h.33c.96-.05 18.89-1.28 35.8-2.42l-10.27-97.35z" fill="#5E8E3E"/>
      <path d="M52.28 48.06l-4.7 13.43s-4.32-2.3-9.5-2.3c-7.61 0-8.01 4.78-8.01 5.99 0 6.58 17.26 9.11 17.26 24.54 0 12.1-7.72 19.8-18.23 19.8-12.78 0-19.34-7.97-19.34-7.97l3.43-11.39s6.73 5.17 12.44 5.17c3.74 0 5.67-2.92 5.67-5.26 0-7.39-17.15-8.43-17.15-23.77 0-12.59 8.94-21.47 21.73-21.47 7.03 0 10.9 2.23 10.9 2.23l-3.5 10.63z" fill="#FFFFFF"/>
    </svg>
  );
}

export function ShiprocketLogo({ className = "w-7 h-7" }) {
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="Shiprocket Logo">
      <rect width="120" height="120" rx="24" fill="#0C2340"/>
      {/* Dynamic Rocket Icon */}
      <path d="M60 22C60 22 76 34 76 56C76 68 70 78 60 86C50 78 44 68 44 56C44 34 60 22 60 22Z" fill="#00B2A9"/>
      <circle cx="60" cy="52" r="10" fill="#0C2340"/>
      <circle cx="60" cy="52" r="5" fill="#FFFFFF"/>
      <path d="M44 64L30 76C30 76 33 60 44 52V64Z" fill="#FF6B35"/>
      <path d="M76 64L90 76C90 76 87 60 76 52V64Z" fill="#FF6B35"/>
      <path d="M53 86L60 98L67 86H53Z" fill="#FFB703"/>
    </svg>
  );
}

export function MetaLogo({ className = "w-7 h-7" }) {
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="Meta Ads Logo">
      <rect width="120" height="120" rx="24" fill="#F0F4FA"/>
      <path d="M83.5 38C76.2 38 69.8 42.4 66.4 48.7C63.2 42.8 57.1 38 49.3 38C37.8 38 29 47.7 29 60C29 72.3 37.8 82 49.3 82C57.2 82 63.4 77.1 66.5 71.1C69.8 77.5 76.2 82 83.5 82C95 82 103 72.3 103 60C103 47.7 95 38 83.5 38ZM49.3 73.5C42.8 73.5 37.8 67.8 37.8 60C37.8 52.2 42.8 46.5 49.3 46.5C55.6 46.5 60.5 51.7 61.3 58.7C60.4 66.2 55.7 73.5 49.3 73.5ZM83.5 73.5C77 73.5 72.1 66.3 71.3 58.7C72.1 51.5 77.2 46.5 83.5 46.5C90 46.5 94.2 52.2 94.2 60C94.2 67.8 90 73.5 83.5 73.5Z" fill="url(#metaGradient)"/>
      <defs>
        <linearGradient id="metaGradient" x1="29" y1="60" x2="103" y2="60" gradientUnits="userSpaceOnUse">
          <stop stopColor="#0064E0"/>
          <stop offset="0.5" stopColor="#0082FB"/>
          <stop offset="1" stopColor="#0064E0"/>
        </linearGradient>
      </defs>
    </svg>
  );
}

export function WooCommerceLogo({ className = "w-6 h-6" }) {
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="WooCommerce Logo">
      <rect width="120" height="120" rx="24" fill="#7F54B3"/>
      <path d="M30 42C30 38 33 35 37 35H83C87 35 90 38 90 42V68C90 72 87 75 83 75H52L40 85V75H37C33 75 30 72 30 68V42Z" fill="#FFFFFF"/>
      <circle cx="48" cy="54" r="5" fill="#7F54B3"/>
      <circle cx="60" cy="54" r="5" fill="#7F54B3"/>
      <circle cx="72" cy="54" r="5" fill="#7F54B3"/>
    </svg>
  );
}

export function AmazonLogo({ className = "w-6 h-6" }) {
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="Amazon Logo">
      <rect width="120" height="120" rx="24" fill="#232F3E"/>
      <path d="M35 70C48 78 72 78 85 70M85 70C82 72 76 74 76 74M85 70C84 66 82 62 82 62" stroke="#FF9900" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M50 42C44 42 40 46 40 52C40 58 45 61 51 61C55 61 58 59 60 57V60H68V43H60V47C58 44 54 42 50 42ZM54 55C50 55 48 53 48 50C48 47 50 45 54 45C57 45 60 47 60 50C60 53 57 55 54 55Z" fill="#FFFFFF"/>
    </svg>
  );
}

export function GoogleAdsLogo({ className = "w-6 h-6" }) {
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="Google Ads Logo">
      <rect width="120" height="120" rx="24" fill="#F8FAFC"/>
      <path d="M42 76L68 31C70 27 76 26 80 28C84 30 85 36 83 40L57 85C55 89 49 90 45 88C41 86 40 80 42 76Z" fill="#FBBC04"/>
      <path d="M83 40L57 85C55 89 49 90 45 88L71 43C73 39 79 38 83 40Z" fill="#4285F4"/>
      <circle cx="43" cy="81" r="11" fill="#34A853"/>
    </svg>
  );
}

export function RazorpayLogo({ className = "w-6 h-6" }) {
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="Razorpay Logo">
      <rect width="120" height="120" rx="24" fill="#0C2340"/>
      <path d="M40 85L62 35H80L58 85H40Z" fill="#00BAF2"/>
      <path d="M58 55L72 35H84L68 55H58Z" fill="#528FF0"/>
    </svg>
  );
}
