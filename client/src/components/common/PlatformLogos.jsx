import React from 'react';

/**
 * Authentic Vector Platform & Device Logos
 * High-fidelity, scalable SVG logos styled to match Apple HIG and LOOMA Design Tokens.
 */

export const InstagramLogo = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <radialGradient id="loomaIgGrad" cx="30%" cy="107%" r="150%" fx="20%" fy="107%">
        <stop offset="0%" stopColor="#fdf497" />
        <stop offset="10%" stopColor="#fdf497" />
        <stop offset="50%" stopColor="#fd5949" />
        <stop offset="70%" stopColor="#d6249f" />
        <stop offset="100%" stopColor="#285AEB" />
      </radialGradient>
    </defs>
    <rect width="24" height="24" rx="6.5" fill="url(#loomaIgGrad)" />
    <rect x="4.5" y="4.5" width="15" height="15" rx="4" stroke="white" strokeWidth="1.6" />
    <circle cx="12" cy="12" r="3.75" stroke="white" strokeWidth="1.6" />
    <circle cx="16.5" cy="7.5" r="1" fill="white" />
  </svg>
);

export const FacebookLogo = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <circle cx="12" cy="12" r="12" fill="#1877F2" />
    <path
      d="M15.2 12.2H13.1V19.5H10.1V12.2H8.6V9.6H10.1V7.9C10.1 6.5 10.9 5 13.3 5H15.4V7.5H13.9C13.2 7.5 13.1 7.8 13.1 8.3V9.6H15.4L15.2 12.2Z"
      fill="white"
    />
  </svg>
);

export const ThreadsLogo = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect width="24" height="24" rx="6.5" fill="#0A0A0A" stroke="rgba(255,255,255,0.2)" strokeWidth="1" />
    <path
      d="M12.186 16.924c-2.483 0-4.148-1.536-4.148-3.829 0-2.49 1.838-4.041 4.37-4.041 2.378 0 4.145 1.378 4.145 3.528 0 .822-.167 1.637-.58 2.215-.46.643-1.127.973-1.884.973-.787 0-1.424-.436-1.554-1.128h-.062c-.443.766-1.285 1.128-2.072 1.128-1.442 0-2.392-.994-2.392-2.33 0-1.631 1.348-2.617 3.256-2.617.47 0 .91.042 1.25.109v-.533c0-1.077-.735-1.748-1.896-1.748-1.002 0-1.688.472-1.84 1.246h-1.35c.19-1.455 1.488-2.41 3.23-2.41 2.012 0 3.256 1.157 3.256 3.018v3.468c0 .54.218.847.607.847.458 0 .825-.369 1.055-.91.298-.707.397-1.547.397-2.38 0-2.899-2.316-4.717-5.552-4.717-3.23 0-5.733 2.115-5.733 5.342 0 3.125 2.36 5.253 5.88 5.253 1.836 0 3.277-.52 4.148-1.37l.794.972c-1.14 1.11-2.906 1.76-4.942 1.76z"
      fill="#FFFFFF"
    />
  </svg>
);

export const AppleLogo = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
    <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.4c.67-.82 1.13-1.96.99-3.1-.99.04-2.18.66-2.88 1.48-.61.71-1.15 1.87-.99 2.98 1.1.09 2.22-.55 2.88-1.36z" />
  </svg>
);

export const AndroidLogo = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
    <path
      fill="#3DDC84"
      d="M17.523 15.3414c-.5511 0-.9993-.4486-.9993-1 0-.5514.4482-1 .9993-1 .5511 0 .9993.4486.9993 1 0 .5514-.4482 1-.9993 1m-11.046 0c-.5511 0-.9993-.4486-.9993-1 0-.5514.4482-1 .9993-1 .5511 0 .9993.4486.9993 1 0 .5514-.4482 1-.9993 1m11.4045-6.02l1.9973-3.4592a.416.416 0 00-.1521-.5676.416.416 0 00-.5676.1521l-2.0223 3.503C15.5902 8.4116 13.8533 8.134 12 8.134c-1.8533 0-3.5902.2776-5.1367.8157L4.841 5.4467a.4161.4161 0 00-.5677-.1521.4157.4157 0 00-.1521.5676l1.9973 3.4592C2.6889 11.1867.3432 14.6589 0 18.761h24c-.3432-4.1021-2.6889-7.5743-6.1185-9.4396"
    />
  </svg>
);
