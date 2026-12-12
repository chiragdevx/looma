import React from 'react';

/**
 * ProviderLogo Component
 * Renders official brand assets from /integrations/.
 */

const LOGO_MAP = {
  shopify: '/integrations/shopify.svg',
  shiprocket: '/integrations/shiprocket.svg',
  lorrigo: '/integrations/lorrigo.png',
  meta: '/integrations/meta.svg',
  meta_ads: '/integrations/meta.svg',
  woocommerce: '/integrations/woocommerce.svg',
  google_ads: '/integrations/google-ads.svg',
  googleads: '/integrations/google-ads.svg',
  amazon: '/integrations/amazon.svg',
  amazon_in: '/integrations/amazon.svg',
  razorpay: '/integrations/razorpay.svg',
  flipkart: '/integrations/flipkart.svg',
  myntra: '/integrations/myntra.svg'
};

// Visual size & proportion tuning per provider inside the white tile
const LOGO_SPECS = {
  shopify: {
    lg: 'w-8 h-8',
    md: 'w-7 h-7',
    sm: 'w-6 h-6'
  },
  shiprocket: {
    lg: 'w-8 h-8',
    md: 'w-7 h-7',
    sm: 'w-6 h-6'
  },
  meta: {
    lg: 'w-8.5 h-6',
    md: 'w-7.5 h-5',
    sm: 'w-6.5 h-4.5'
  },
  woocommerce: {
    lg: 'w-8 h-8',
    md: 'w-7 h-7',
    sm: 'w-6 h-6'
  },
  google_ads: {
    lg: 'w-8 h-8',
    md: 'w-7 h-7',
    sm: 'w-6 h-6'
  },
  amazon_in: {
    lg: 'w-8 h-8',
    md: 'w-7 h-7',
    sm: 'w-6 h-6'
  },
  razorpay: {
    lg: 'w-8 h-8',
    md: 'w-7 h-7',
    sm: 'w-6 h-6'
  },
  flipkart: {
    lg: 'w-8 h-8',
    md: 'w-7 h-7',
    sm: 'w-6 h-6'
  },
  myntra: {
    lg: 'w-8 h-8',
    md: 'w-7 h-7',
    sm: 'w-6 h-6'
  }
};

export default function ProviderLogo({ provider, size = 'md', className = '' }) {
  const norm = String(provider || '').toLowerCase().trim();
  const src = LOGO_MAP[norm] || `/integrations/${norm}.svg`;
  const specs = LOGO_SPECS[norm] || { lg: 'w-8 h-8', md: 'w-7 h-7', sm: 'w-6 h-6' };
  
  // Premium white rounded-square tile dimensions and radiuses
  const containerClasses = size === 'xs'
    ? 'h-6 w-6 rounded-md p-0.5'
    : size === 'lg'
    ? 'w-13 h-13 sm:w-14 sm:h-14 rounded-2xl p-2.5 shadow-xs' 
    : size === 'sm' 
    ? 'w-10 h-10 sm:w-11 sm:h-11 rounded-xl p-2 shadow-2xs' 
    : 'w-12 h-12 rounded-xl p-2 shadow-xs';

  const imgSize = size === 'xs' ? 'h-4 w-4' : size === 'lg' ? specs.lg : size === 'sm' ? specs.sm : specs.md;

  return (
    <div className={`${containerClasses} shrink-0 bg-white border border-slate-200/80 dark:border-white/10 flex items-center justify-center select-none transition-transform group-hover:scale-105 duration-200 ${className}`}>
      {norm === 'lorrigo' ? (
        <div className={`${imgSize} flex items-center`}>
          <span
            role="img"
            aria-label="Lorrigo logo"
            className="w-full bg-no-repeat"
            style={{
              // Frame the symbol in the official square artwork. The name is on the card.
              aspectRatio: '416 / 170',
              backgroundImage: `url(${src})`,
              backgroundSize: '288.4615% auto',
              backgroundPosition: '1.7857% 48.7379%'
            }}
          />
        </div>
      ) : (
        <img
          src={src}
          alt={`${norm} brand logo`}
          className={`${imgSize} object-contain`}
          loading="eager"
          onError={(e) => {
            // Fallback if double extension was requested
            if (!e.target.src.endsWith('.svg.svg')) {
              e.target.src = `${src}.svg`;
            }
          }}
        />
      )}
    </div>
  );
}
