import {
  Sun,
  Calendar,
  Moon,
  Globe,
  Rocket,
  Flame,
  Sparkles,
  Star,
  Circle,
  ShoppingCart,
  Briefcase,
  Heart,
  Book,
  Coffee,
  CheckSquare,
  Plane,
  Music,
  Video,
  Zap,
  Home,
  Gamepad2,
  Dumbbell,
  Palette,
  GraduationCap,
  Code,
  Scissors,
  Camera,
  Utensils,
  Droplets,
  Trophy,
  Car,
  Bike,
  Train,
  Ticket,
  Glasses,
  Headphones,
  Watch,
  Shield,
  Key,
  Lock,
  Bell,
  Folder,
  FolderOpen,
} from 'lucide-react';
import type { ComponentType } from 'react';

/**
 * Mapa centralizado de nombres de icono a componentes Lucide.
 * Fuente única de verdad — elimina duplicaciones en Sidebar, MainContent, CycleModal y ListConfigModal.
 */
export const CYCLE_ICON_MAP: Record<string, ComponentType<any>> = {
  sun: Sun,
  calendar: Calendar,
  moon: Moon,
  globe: Globe,
  rocket: Rocket,
  flame: Flame,
  sparkles: Sparkles,
  star: Star,
  circle: Circle,
};

export const CYCLE_ICON_NAMES = Object.keys(CYCLE_ICON_MAP);

export function getCycleIcon(iconName: string): ComponentType<any> {
  return CYCLE_ICON_MAP[iconName] || Circle;
}

export const LIST_ICON_MAP: Record<string, ComponentType<any>> = {
  list: CheckSquare,
  folder: Folder,
  'folder-open': FolderOpen,
  cart: ShoppingCart,
  briefcase: Briefcase,
  heart: Heart,
  book: Book,
  coffee: Coffee,
  plane: Plane,
  music: Music,
  video: Video,
  zap: Zap,
  home: Home,
  gamepad: Gamepad2,
  dumbbell: Dumbbell,
  palette: Palette,
  cap: GraduationCap,
  code: Code,
  scissors: Scissors,
  camera: Camera,
  food: Utensils,
  water: Droplets,
  fire: Flame,
  sun: Sun,
  moon: Moon,
  star: Star,
  trophy: Trophy,
  car: Car,
  bike: Bike,
  train: Train,
  ticket: Ticket,
  glasses: Glasses,
  headphones: Headphones,
  watch: Watch,
  shield: Shield,
  key: Key,
  lock: Lock,
  bell: Bell,
};

export const LIST_ICON_NAMES = Object.keys(LIST_ICON_MAP);

export function getListIcon(iconName?: string, isFolder?: boolean): ComponentType<any> {
  if (iconName && LIST_ICON_MAP[iconName]) {
    return LIST_ICON_MAP[iconName];
  }
  return isFolder ? Folder : CheckSquare;
}
