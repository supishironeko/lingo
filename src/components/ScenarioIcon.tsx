import {
  Briefcase,
  Building2,
  Coffee,
  HandHeart,
  MessageCircle,
  PhoneCall,
  Plane,
  ShoppingBag,
  Stethoscope,
} from 'lucide-react';
import type { ScenarioDefinition } from '../types/lingo';

interface ScenarioIconProps {
  name: ScenarioDefinition['iconName'];
  size?: number;
  className?: string;
}

export function ScenarioIcon({ name, size = 20, className = '' }: ScenarioIconProps) {
  switch (name) {
    case 'Coffee':
      return <Coffee size={size} className={className} aria-hidden="true" />;
    case 'Briefcase':
      return <Briefcase size={size} className={className} aria-hidden="true" />;
    case 'Plane':
      return <Plane size={size} className={className} aria-hidden="true" />;
    case 'Stethoscope':
      return <Stethoscope size={size} className={className} aria-hidden="true" />;
    case 'HandHeart':
      return <HandHeart size={size} className={className} aria-hidden="true" />;
    case 'PhoneCall':
      return <PhoneCall size={size} className={className} aria-hidden="true" />;
    case 'ShoppingBag':
      return <ShoppingBag size={size} className={className} aria-hidden="true" />;
    case 'Building2':
      return <Building2 size={size} className={className} aria-hidden="true" />;
    default:
      return <MessageCircle size={size} className={className} aria-hidden="true" />;
  }
}

export function getScenarioAccentClasses(accent: ScenarioDefinition['accent']): {
  bg: string;
  text: string;
  border: string;
} {
  switch (accent) {
    case 'amber':
      return { bg: 'bg-amber-100', text: 'text-amber-800', border: 'border-amber-300' };
    case 'coral':
      return { bg: 'bg-rose-100', text: 'text-rose-800', border: 'border-rose-300' };
    case 'sky':
      return { bg: 'bg-sky-100', text: 'text-sky-800', border: 'border-sky-300' };
    case 'emerald':
      return { bg: 'bg-emerald-100', text: 'text-emerald-800', border: 'border-emerald-300' };
    case 'violet':
      return { bg: 'bg-violet-100', text: 'text-violet-800', border: 'border-violet-300' };
    default:
      return { bg: 'bg-teal-100', text: 'text-teal-800', border: 'border-teal-300' };
  }
}
