import {
  Archive,
  Armchair,
  Bath,
  BedDouble,
  Briefcase,
  ChefHat,
  Droplets,
  Flame,
  Layers,
  LayoutGrid,
  Lightbulb,
  LucideIcon,
  Paintbrush,
  Package,
  Sofa,
  Sparkles,
  Store,
  UtensilsCrossed,
} from 'lucide-react';
import { RoomType } from '../types/spaceScan';

export interface SpaceNeedOption {
  id: string;
  label: string;
  hint: string;
  icon: LucideIcon;
}

export const ROOM_TYPE_ICONS: Record<RoomType, LucideIcon> = {
  Kitchen: UtensilsCrossed,
  Bedroom: BedDouble,
  'Living room': Sofa,
  Bathroom: Bath,
  'Dining room': UtensilsCrossed,
  Office: Briefcase,
  Restaurant: ChefHat,
  'Retail shop': Store,
  'Commercial kitchen': Flame,
  'Storage room': Archive,
  Other: Package,
};

export const ROOM_NEED_OPTIONS: Record<RoomType, SpaceNeedOption[]> = {
  Office: [
    { id: 'office-furniture', label: 'Furniture', hint: 'Desks, chairs & cabinets', icon: Armchair },
    { id: 'office-paint', label: 'Paint & Walls', hint: 'Colors & wall finish', icon: Paintbrush },
    { id: 'office-lighting', label: 'Lighting', hint: 'Task & ceiling lamps', icon: Lightbulb },
    { id: 'office-flooring', label: 'Flooring & Rugs', hint: 'Carpets, tiles & wood', icon: Layers },
    { id: 'office-partitions', label: 'Partitions & Shelves', hint: 'Dividers & bookcases', icon: LayoutGrid },
    { id: 'office-full', label: 'Full Office Setup', hint: 'Complete turnkey fit', icon: Sparkles },
  ],
  Kitchen: [
    { id: 'kitchen-kitchenware', label: 'Kitchenware', hint: 'Cookware, pots & utensils', icon: UtensilsCrossed },
    { id: 'kitchen-furniture', label: 'Kitchen Furniture', hint: 'Cabinets, island & stools', icon: Archive },
    { id: 'kitchen-paint', label: 'Paint & Tiles', hint: 'Wall paint & backsplash', icon: Paintbrush },
    { id: 'kitchen-appliances', label: 'Appliances', hint: 'Stoves, hoods & fridges', icon: Flame },
    { id: 'kitchen-countertops', label: 'Countertops & Sinks', hint: 'Surfaces & plumbing', icon: Droplets },
    { id: 'kitchen-full', label: 'Full Kitchen Fit', hint: 'Complete modular setup', icon: Sparkles },
  ],
  'Commercial kitchen': [
    { id: 'comm-kitchenware', label: 'Kitchenware', hint: 'Commercial pots & tools', icon: UtensilsCrossed },
    { id: 'comm-furniture', label: 'Prep Tables & Racks', hint: 'Steel benches & storage', icon: Archive },
    { id: 'comm-paint', label: 'Paint & Wall Tiles', hint: 'Washable wall finish', icon: Paintbrush },
    { id: 'comm-equipment', label: 'Cooking Equipment', hint: 'Ovens, burners & hoods', icon: Flame },
    { id: 'comm-plumbing', label: 'Sinks & Wash Bays', hint: 'Sinks & drainage fit', icon: Droplets },
  ],
  'Living room': [
    { id: 'living-furniture', label: 'Furniture', hint: 'Sofas, tables & seating', icon: Sofa },
    { id: 'living-paint', label: 'Paint & Walls', hint: 'Interior paint & finish', icon: Paintbrush },
    { id: 'living-lighting', label: 'Lighting & Decor', hint: 'Lamps, sconces & ambience', icon: Lightbulb },
    { id: 'living-flooring', label: 'Flooring & Rugs', hint: 'Rugs, wood & tiles', icon: Layers },
    { id: 'living-shelving', label: 'TV Wall & Shelves', hint: 'Media units & storage', icon: LayoutGrid },
    { id: 'living-full', label: 'Full Living Setup', hint: 'Complete room styling', icon: Sparkles },
  ],
  Bedroom: [
    { id: 'bedroom-furniture', label: 'Bed & Furniture', hint: 'Beds, stands & seating', icon: BedDouble },
    { id: 'bedroom-paint', label: 'Paint & Wallpaper', hint: 'Calm wall finishes', icon: Paintbrush },
    { id: 'bedroom-storage', label: 'Wardrobe & Storage', hint: 'Closets & dressers', icon: Archive },
    { id: 'bedroom-lighting', label: 'Lighting', hint: 'Bedside & ceiling lights', icon: Lightbulb },
    { id: 'bedroom-flooring', label: 'Flooring & Rugs', hint: 'Soft rugs & finishes', icon: Layers },
  ],
  Bathroom: [
    { id: 'bath-vanity', label: 'Vanity & Fixtures', hint: 'Basins, tubs & toilets', icon: Bath },
    { id: 'bath-paint', label: 'Tiles & Paint', hint: 'Waterproof wall finish', icon: Paintbrush },
    { id: 'bath-lighting', label: 'Mirrors & Lights', hint: 'LED mirrors & sconces', icon: Lightbulb },
    { id: 'bath-taps', label: 'Taps & Showers', hint: 'Mixers & brassware', icon: Droplets },
  ],
  'Dining room': [
    { id: 'dining-furniture', label: 'Dining Furniture', hint: 'Tables, chairs & buffets', icon: Armchair },
    { id: 'dining-kitchenware', label: 'Table & Kitchenware', hint: 'Serving & cookware sets', icon: UtensilsCrossed },
    { id: 'dining-paint', label: 'Paint & Walls', hint: 'Feature wall & paint', icon: Paintbrush },
    { id: 'dining-lighting', label: 'Lighting', hint: 'Pendants & chandeliers', icon: Lightbulb },
  ],
  Restaurant: [
    { id: 'rest-kitchenware', label: 'Kitchenware', hint: 'Chef cookware & service', icon: UtensilsCrossed },
    { id: 'rest-furniture', label: 'Seating & Tables', hint: 'Booths, tables & chairs', icon: Armchair },
    { id: 'rest-paint', label: 'Paint & Decor', hint: 'Brand walls & finishes', icon: Paintbrush },
    { id: 'rest-lighting', label: 'Lighting', hint: 'Dining mood lighting', icon: Lightbulb },
  ],
  'Retail shop': [
    { id: 'retail-displays', label: 'Shelves & Counters', hint: 'Displays & cash desks', icon: LayoutGrid },
    { id: 'retail-paint', label: 'Paint & Branding', hint: 'Shop walls & finish', icon: Paintbrush },
    { id: 'retail-lighting', label: 'Spotlights & Lighting', hint: 'Track & display lights', icon: Lightbulb },
    { id: 'retail-seating', label: 'Seating', hint: 'Guest benches & stools', icon: Armchair },
  ],
  'Storage room': [
    { id: 'storage-shelves', label: 'Shelving & Racks', hint: 'Wall & floor racking', icon: LayoutGrid },
    { id: 'storage-cabinets', label: 'Cabinets & Bins', hint: 'Closed storage units', icon: Archive },
    { id: 'storage-paint', label: 'Paint & Floor', hint: 'Clean wall & floor coat', icon: Paintbrush },
    { id: 'storage-lighting', label: 'Lighting', hint: 'Overhead LEDs', icon: Lightbulb },
  ],
  Other: [
    { id: 'other-furniture', label: 'Furniture', hint: 'Tables, chairs & units', icon: Armchair },
    { id: 'other-paint', label: 'Paint & Walls', hint: 'Interior paint & trim', icon: Paintbrush },
    { id: 'other-kitchenware', label: 'Kitchenware', hint: 'Cookware & utensils', icon: UtensilsCrossed },
    { id: 'other-lighting', label: 'Lighting', hint: 'Lamps & fixtures', icon: Lightbulb },
    { id: 'other-flooring', label: 'Flooring & Rugs', hint: 'Tiles, wood & rugs', icon: Layers },
    { id: 'other-custom', label: 'Custom Setup', hint: 'Other space item', icon: Sparkles },
  ],
};

export function getSpaceNeedOptions(roomType: RoomType): SpaceNeedOption[] {
  return ROOM_NEED_OPTIONS[roomType] || ROOM_NEED_OPTIONS.Other;
}

export function formatSpaceProductLine(roomType: RoomType, needLabel?: string | null): string {
  const options = getSpaceNeedOptions(roomType);
  const chosen = needLabel && needLabel.trim() ? needLabel.trim() : options[0].label;
  return `${roomType} · ${chosen}`.slice(0, 120);
}
