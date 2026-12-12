import React from 'react';
import { 
  Play, 
  Image as ImageIcon, 
  Layers, 
  FileText, 
  ShoppingBag 
} from 'lucide-react';

/**
 * Universal Ad Format Resolver & Badging
 * Resolves ad media types across Meta, Google Ads (Search/Shopping/PMax), and Catalog feeds.
 */
export function getAdFormatMeta(ad) {
  if (!ad) {
    return {
      type: 'IMAGE',
      label: 'IMG',
      bgClass: 'bg-blue-600 text-white shadow-2xs',
      icon: ImageIcon,
      isFill: false
    };
  }

  const rawFormat = String(ad.format || ad.creativeType || ad.type || ad.mediaType || '').toUpperCase();
  const name = String(ad.adName || ad.name || ad.title || '').trim();

  // 1. Video Ads (Meta Reels/Video, YouTube, TikTok)
  const isVideo = rawFormat === 'VIDEO' ||
    Boolean(ad.videoUrl || ad.video_id) ||
    /\b(VID|VIDEO|VIDS|REEL|REELS|UGC|HOOK)\b/i.test(name) ||
    /\bV\d+\b/i.test(name) ||
    /\|(\s*)VID(\s*)\|/i.test(name) ||
    name.toUpperCase().includes('VIDEO');

  if (isVideo) {
    return {
      type: 'VIDEO',
      label: 'VID',
      bgClass: 'bg-purple-600 text-white shadow-2xs',
      icon: Play,
      isFill: true
    };
  }

  // 2. Carousel Ads (Meta Carousel, Multi-card)
  const isCarousel = rawFormat === 'CAROUSEL' ||
    Boolean(ad.isCarousel) ||
    (Array.isArray(ad.carouselCards) && ad.carouselCards.length > 0) ||
    /\b(CAROUSEL|CARO|MULTI[-_\s]?IMG|SLIDESHOW)\b/i.test(name);

  if (isCarousel) {
    return {
      type: 'CAROUSEL',
      label: 'CRS',
      bgClass: 'bg-amber-600 text-white shadow-2xs',
      icon: Layers,
      isFill: false
    };
  }

  // 3. Shopping / PLA / Catalog Ads (Meta Catalog, Google Shopping, Performance Max)
  const isShopping = rawFormat === 'SHOPPING' ||
    rawFormat === 'PLA' ||
    rawFormat === 'CATALOG' ||
    /\b(SHOPPING|PLA|CATALOGUE?|DPA|DYNAMIC\s*PRODUCT)\b/i.test(name);

  if (isShopping) {
    return {
      type: 'SHOPPING',
      label: 'SHOP',
      bgClass: 'bg-emerald-600 text-white shadow-2xs',
      icon: ShoppingBag,
      isFill: false
    };
  }

  // 4. Text / Search Ads (Google Search Ads, Responsive Search Ads)
  const isText = rawFormat === 'TEXT' ||
    rawFormat === 'SEARCH' ||
    rawFormat === 'RSA' ||
    /\b(TEXT\s*AD|SEARCH\s*AD|RSA|KEYWORDS?)\b/i.test(name);

  if (isText) {
    return {
      type: 'TEXT',
      label: 'TXT',
      bgClass: 'bg-sky-600 text-white shadow-2xs',
      icon: FileText,
      isFill: false
    };
  }

  // 5. Image Ads (Single Graphic / Banner / Creative)
  return {
    type: 'IMAGE',
    label: 'IMG',
    bgClass: 'bg-blue-600 text-white shadow-2xs',
    icon: ImageIcon,
    isFill: false
  };
}

export default function AdFormatBadge({ ad, className = '' }) {
  const meta = getAdFormatMeta(ad);
  const Icon = meta.icon;

  return (
    <span 
      className={`px-1.5 py-0.2 rounded text-[8px] font-mono font-bold shrink-0 flex items-center gap-0.5 tracking-wider ${meta.bgClass} ${className}`}
      title={`${meta.type} Ad`}
    >
      <Icon className={`w-2 h-2 ${meta.isFill ? 'fill-white' : ''}`} />
      <span>{meta.label}</span>
    </span>
  );
}
