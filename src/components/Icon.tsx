import type { LucideProps } from 'lucide-react'
import { iconComponent, type IconName } from './iconRegistry'

export type { IconName }
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  AtSign,
  Ban,
  Banknote,
  Bell,
  Building2,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CalendarX,
  Calculator,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Cookie,
  Copy,
  CreditCard,
  Database,
  Download,
  Droplets,
  Eye,
  EyeOff,
  FileBadge2,
  FileCheck2,
  FilePlus2,
  FileSearch,
  FileText,
  FlaskConical,
  Flower,
  Gauge,
  Globe,
  Hand,
  Hash,
  HelpCircle,
  History,
  Home,
  ImagePlus,
  Inbox,
  Info,
  KeyRound,
  LayoutDashboard,
  LayoutGrid,
  LifeBuoy,
  List,
  Lock,
  LogOut,
  Mail,
  MailCheck,
  MailOpen,
  Map,
  MapPin,
  Menu,
  MessageCircle,
  MessageSquare,
  Minus,
  Moon,
  Navigation,
  Paperclip,
  Pause,
  Pencil,
  Phone,
  Plus,
  Receipt,
  Reply,
  RotateCcw,
  RotateCw,
  Scissors,
  Search,
  SearchX,
  Send,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Stethoscope,
  Store,
  Sun,
  Tag,
  Trash2,
  TrendingUp,
  Unlink,
  Upload,
  User,
  UserPlus,
  UserX,
  Users,
  VenetianMask,
  Waves,
  WifiOff,
  Wrench,
  X,
  type LucideProps,
} from 'lucide-react'

// Lucide dropped brand/trademark icons (Instagram, Facebook, LinkedIn) from its set —
// minimal outline glyphs in the same 24x24/stroke-1.75 style fill the gap for footer links.
function Instagram(props: LucideProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={props.size}
      height={props.size}
      fill="none"
      stroke="currentColor"
      strokeWidth={props.strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="0.75" fill="currentColor" stroke="none" />
    </svg>
  )
}
function Facebook(props: LucideProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={props.size}
      height={props.size}
      fill="none"
      stroke="currentColor"
      strokeWidth={props.strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M15 3h-2a5 5 0 0 0-5 5v3H6v4h2v6h4v-6h2.5l.5-4H12V8a1 1 0 0 1 1-1h2z" />
    </svg>
  )
}
function Linkedin(props: LucideProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={props.size}
      height={props.size}
      fill="none"
      stroke="currentColor"
      strokeWidth={props.strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <line x1="7.5" y1="10" x2="7.5" y2="17" />
      <circle cx="7.5" cy="6.7" r="0.9" fill="currentColor" stroke="none" />
      <path d="M11.5 17v-4.2a2.3 2.3 0 0 1 4.6 0V17" />
      <line x1="11.5" y1="10" x2="11.5" y2="17" />
    </svg>
  )
}

// klnda design system: Lucide, stroke 1.75, outline only (see the design system readme's
// "ICONOGRAPHY" section). Icons are looked up by kebab-case name, matching the reference
// mockup's `data-lucide="..."` convention, since seed data (categories, steps) carries icon
// names as strings.
const registry = {
  'alert-circle': AlertCircle,
  'alert-triangle': AlertTriangle,
  'arrow-left': ArrowLeft,
  'arrow-right': ArrowRight,
  'arrow-up-right': ArrowUpRight,
  'at-sign': AtSign,
  ban: Ban,
  banknote: Banknote,
  bell: Bell,
  'building-2': Building2,
  'calendar-check': CalendarCheck,
  'calendar-clock': CalendarClock,
  'calendar-days': CalendarDays,
  'calendar-plus': CalendarPlus,
  'calendar-x': CalendarX,
  calculator: Calculator,
  check: Check,
  'chevron-down': ChevronDown,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  clock: Clock,
  compass: Compass,
  cookie: Cookie,
  copy: Copy,
  'credit-card': CreditCard,
  database: Database,
  download: Download,
  droplets: Droplets,
  eye: Eye,
  'eye-off': EyeOff,
  facebook: Facebook,
  'file-badge-2': FileBadge2,
  'file-check-2': FileCheck2,
  'file-plus-2': FilePlus2,
  'file-search': FileSearch,
  'file-text': FileText,
  'flask-conical': FlaskConical,
  flower: Flower,
  gauge: Gauge,
  globe: Globe,
  hand: Hand,
  hash: Hash,
  'help-circle': HelpCircle,
  history: History,
  home: Home,
  'image-plus': ImagePlus,
  inbox: Inbox,
  info: Info,
  instagram: Instagram,
  'key-round': KeyRound,
  'layout-dashboard': LayoutDashboard,
  'layout-grid': LayoutGrid,
  'life-buoy': LifeBuoy,
  linkedin: Linkedin,
  list: List,
  lock: Lock,
  'log-out': LogOut,
  mail: Mail,
  'mail-check': MailCheck,
  'mail-open': MailOpen,
  map: Map,
  'map-pin': MapPin,
  menu: Menu,
  'message-circle': MessageCircle,
  'message-square': MessageSquare,
  minus: Minus,
  moon: Moon,
  navigation: Navigation,
  paperclip: Paperclip,
  pause: Pause,
  pencil: Pencil,
  phone: Phone,
  plus: Plus,
  receipt: Receipt,
  reply: Reply,
  'rotate-ccw': RotateCcw,
  'rotate-cw': RotateCw,
  scissors: Scissors,
  search: Search,
  'search-x': SearchX,
  send: Send,
  settings: Settings,
  shield: Shield,
  'shield-alert': ShieldAlert,
  'shield-check': ShieldCheck,
  'sliders-horizontal': SlidersHorizontal,
  smartphone: Smartphone,
  sparkles: Sparkles,
  stethoscope: Stethoscope,
  store: Store,
  sun: Sun,
  tag: Tag,
  'trash-2': Trash2,
  'trending-up': TrendingUp,
  unlink: Unlink,
  upload: Upload,
  user: User,
  'user-plus': UserPlus,
  'user-x': UserX,
  users: Users,
  'venetian-mask': VenetianMask,
  waves: Waves,
  'wifi-off': WifiOff,
  wrench: Wrench,
  x: X,
} satisfies Record<string, React.ComponentType<LucideProps>>

export type IconName = keyof typeof registry

export function Icon({ name, size = 18, strokeWidth = 1.75, ...props }: { name: IconName } & LucideProps) {
  const Component = iconComponent(name)
  return <Component size={size} strokeWidth={strokeWidth} {...props} />
}
