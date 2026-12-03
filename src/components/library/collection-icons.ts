import {
  Bird, Bot, Box, Building2, Car, Cat, Crown, Dog, Film, Fish, Flower2, Folder, Gamepad2, Gem, Ghost, Heart, House,
  Image, Lamp, Leaf, Mountain, Music, Package, Palette, Printer, Rocket, Shield, Shirt, Skull, Sofa, Sparkles, Star,
  Swords, TreePine, Users, Utensils, Wrench, type LucideIcon,
} from 'lucide-react'

/** Icons a collection can use. Stored by key in the library index. */
export const COLLECTION_ICONS: Record<string, LucideIcon> = {
  folder: Folder,
  users: Users,
  bot: Bot,
  skull: Skull,
  ghost: Ghost,
  crown: Crown,
  swords: Swords,
  shield: Shield,
  gem: Gem,
  car: Car,
  rocket: Rocket,
  'building-2': Building2,
  house: House,
  sofa: Sofa,
  lamp: Lamp,
  utensils: Utensils,
  shirt: Shirt,
  'tree-pine': TreePine,
  leaf: Leaf,
  'flower-2': Flower2,
  mountain: Mountain,
  cat: Cat,
  dog: Dog,
  bird: Bird,
  fish: Fish,
  box: Box,
  package: Package,
  printer: Printer,
  wrench: Wrench,
  'gamepad-2': Gamepad2,
  palette: Palette,
  image: Image,
  film: Film,
  music: Music,
  sparkles: Sparkles,
  star: Star,
  heart: Heart,
}

export const DEFAULT_COLLECTION_ICON = 'folder'

export function collectionIcon(key: string | undefined): LucideIcon {
  return COLLECTION_ICONS[key ?? DEFAULT_COLLECTION_ICON] ?? Folder
}
