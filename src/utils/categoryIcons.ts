import React from 'react';
import { ForkKnifeIcon as ForkKnife, CoffeeIcon as Coffee, BowlFoodIcon as BowlFood, TrainIcon as Train, GasPumpIcon as GasPump, ShoppingCartIcon as ShoppingCart, BasketIcon as Basket, BagIcon as Bag, TShirtIcon as TShirt, HouseIcon as House, FilmSlateIcon as FilmSlate, BookOpenIcon as BookOpen, DeviceMobileIcon as DeviceMobile, HeartbeatIcon as Heartbeat, FirstAidIcon as FirstAid, GraduationCapIcon as GraduationCap, WalletIcon as Wallet, CoinsIcon as Coins, TrendUpIcon as TrendUp, PlusCircleIcon as PlusCircle, BankIcon as Bank, MoneyIcon as Money, ArrowsLeftRightIcon as ArrowsLeftRight, ScalesIcon as Scales, CreditCardIcon as CreditCard, ArrowUpRightIcon as ArrowUpRight, ArrowDownLeftIcon as ArrowDownLeft, CheckCircleIcon as CheckCircle, ArrowElbowDownRightIcon as ArrowElbowDownRight, ReceiptIcon as Receipt, BriefcaseIcon as Briefcase, PaperclipIcon as Paperclip, MapPinIcon as MapPin, CalendarCheckIcon as CalendarCheck, LaptopIcon as Laptop, CameraIcon as Camera, HeadphonesIcon as Headphones, GameControllerIcon as GameController, WatchIcon as Watch, CarIcon as Car, BicycleIcon as Bicycle, TelevisionIcon as Television, PackageIcon as Package, ArmchairIcon as Armchair, PawPrintIcon as PawPrint, BabyIcon as Baby, AirplaneIcon as Airplane, TaxiIcon as Taxi, BusIcon as Bus, GiftIcon as Gift, MusicNotesIcon as MusicNotes, SparkleIcon as Sparkle, CloudIcon as Cloud, WrenchIcon as Wrench, LightningIcon as Lightning, DropIcon as Drop, BarbellIcon as Barbell, TicketIcon as Ticket, ShieldCheckIcon as ShieldCheck, UsersIcon as Users, QuestionIcon as Question, SprayBottleIcon as SprayBottle, WineIcon as Wine, OrangeSliceIcon as OrangeSlice, HandHeartIcon as HandHeart, BedIcon as Bed, TrophyIcon as Trophy, PercentIcon as Percent, MagicWandIcon as MagicWand, SquaresFourIcon as SquaresFour, GlobeIcon as Globe, type Icon as PhosphorIconType, type IconProps as PhosphorIconProps } from '@phosphor-icons/react';

export type CategoryIconProps = PhosphorIconProps;

const adaptedIconCache = new WeakMap<PhosphorIconType, React.FC<CategoryIconProps>>();

function adapt(IconComp: PhosphorIconType): React.FC<CategoryIconProps> {
  const cached = adaptedIconCache.get(IconComp);
  if (cached) return cached;
  const AdaptedIcon: React.FC<CategoryIconProps> = ({ weight = 'duotone', ...props }) =>
    React.createElement(IconComp, { weight, ...props });
  adaptedIconCache.set(IconComp, AdaptedIcon);
  return AdaptedIcon;
}

const ICON_MAP: Record<string, React.FC<CategoryIconProps>> = {
  utensils: adapt(ForkKnife),
  food: adapt(ForkKnife),
  coffee: adapt(Coffee),
  wine: adapt(Wine),
  'bowl-food': adapt(BowlFood),
  dining: adapt(ForkKnife),

  'train-front': adapt(Train),
  train: adapt(Train),
  fuel: adapt(GasPump),
  car: adapt(Car),
  taxi: adapt(Taxi),
  bus: adapt(Bus),
  bike: adapt(Bicycle),
  bicycle: adapt(Bicycle),
  airplane: adapt(Airplane),
  plane: adapt(Airplane),

  'shopping-cart': adapt(ShoppingCart),
  cart: adapt(ShoppingCart),
  basket: adapt(Basket),
  supermarket: adapt(Basket),
  'orange-slice': adapt(OrangeSlice),
  fruit: adapt(OrangeSlice),
  bag: adapt(Bag),
  shirt: adapt(TShirt),
  clothes: adapt(TShirt),
  'magic-wand': adapt(MagicWand),
  beauty: adapt(MagicWand),
  'spray-bottle': adapt(SprayBottle),

  house: adapt(House),
  home: adapt(House),
  bed: adapt(Bed),
  hotel: adapt(Bed),
  lightning: adapt(Lightning),
  utilities: adapt(Lightning),
  water: adapt(Drop),
  wrench: adapt(Wrench),
  repair: adapt(Wrench),

  clapperboard: adapt(FilmSlate),
  movie: adapt(FilmSlate),
  music: adapt(MusicNotes),
  'music-notes': adapt(MusicNotes),
  tv: adapt(Television),
  gamepad: adapt(GameController),
  'gamepad-2': adapt(GameController),
  laptop: adapt(Laptop),
  camera: adapt(Camera),
  headphones: adapt(Headphones),
  watch: adapt(Watch),
  sport: adapt(Barbell),
  fitness: adapt(Barbell),
  barbell: adapt(Barbell),

  smartphone: adapt(DeviceMobile),
  phone: adapt(DeviceMobile),
  cloud: adapt(Cloud),
  globe: adapt(Globe),
  subscription: adapt(Sparkle),
  software: adapt(Sparkle),
  sparkles: adapt(Sparkle),

  'heart-pulse': adapt(Heartbeat),
  medical: adapt(Heartbeat),
  'hand-heart': adapt(HandHeart),
  charity: adapt(HandHeart),
  donate: adapt(HandHeart),
  firstaid: adapt(FirstAid),
  'first-aid': adapt(FirstAid),
  'shield-check': adapt(ShieldCheck),
  insurance: adapt(ShieldCheck),

  'book-open': adapt(BookOpen),
  book: adapt(BookOpen),
  'graduation-cap': adapt(GraduationCap),
  education: adapt(GraduationCap),

  users: adapt(Users),
  social: adapt(Users),
  gift: adapt(Gift),
  baby: adapt(Baby),
  pet: adapt(PawPrint),
  'paw-print': adapt(PawPrint),
  ticket: adapt(Ticket),

  wallet: adapt(Wallet),
  coins: adapt(Coins),
  trophy: adapt(Trophy),
  bonus: adapt(Trophy),
  percent: adapt(Percent),
  interest: adapt(Percent),
  'trending-up': adapt(TrendUp),
  'plus-circle': adapt(PlusCircle),
  landmark: adapt(Bank),
  bank: adapt(Bank),
  banknote: adapt(Money),
  money: adapt(Money),
  'credit-card': adapt(CreditCard),
  scale: adapt(Scales),
  scales: adapt(Scales),
  'arrow-right-left': adapt(ArrowsLeftRight),
  'arrow-left-right': adapt(ArrowsLeftRight),
  'arrow-up-right': adapt(ArrowUpRight),
  'arrow-down-left': adapt(ArrowDownLeft),
  'check-circle-2': adapt(CheckCircle),
  'corner-down-right': adapt(ArrowElbowDownRight),
  'receipt-text': adapt(Receipt),
  receipt: adapt(Receipt),
  briefcase: adapt(Briefcase),
  paperclip: adapt(Paperclip),
  'map-pin': adapt(MapPin),
  'calendar-clock': adapt(CalendarCheck),
  box: adapt(Package),
  package: adapt(Package),
  'squares-four': adapt(SquaresFour),
  other: adapt(SquaresFour),
  armchair: adapt(Armchair),
  sofa: adapt(Armchair),
};

const DefaultQuestionIcon = adapt(Question);

const ICON_ALIASES: Record<string, string> = {
  music: 'music-notes',
  subscription: 'sparkles',
  software: 'sparkles',
  sport: 'barbell',
  fitness: 'barbell',
  package: 'box',
  plane: 'airplane',
  bicycle: 'bike',
  home: 'house',
  phone: 'smartphone',
};

const ICON_LABELS: Record<string, string> = {
  smartphone: '手机',
  laptop: '电脑',
  camera: '相机',
  headphones: '耳机',
  gamepad: '游戏机',
  watch: '手表',
  tv: '电视',
  cloud: '云服务',
  sparkles: '会员',
  armchair: '家具',
  house: '房屋',
  bed: '床品',
  shirt: '服饰',
  bag: '箱包',
  box: '收纳',
  gift: '礼物',
  wrench: '维修',
  'magic-wand': '美妆',
  'spray-bottle': '洗护',
  lightning: '电力',
  water: '水费',
  car: '汽车',
  bike: '单车',
  airplane: '机票',
  'train-front': '火车',
  bus: '公交',
  taxi: '打车',
  fuel: '加油',
  'map-pin': '定位',
  utensils: '堂食',
  'bowl-food': '简餐',
  coffee: '咖啡',
  wine: '酒水',
  'orange-slice': '生鲜',
  'shopping-cart': '超市',
  basket: '买菜',
  clapperboard: '影视',
  'music-notes': '音乐',
  'book-open': '阅读',
  'graduation-cap': '学习',
  barbell: '健身',
  'paw-print': '宠物',
  baby: '母婴',
  ticket: '门票',
  users: '人情',
  'credit-card': '银行卡',
  wallet: '钱包',
  coins: '零钱',
  receipt: '票据',
  'shield-check': '保险',
  landmark: '机构',
  trophy: '收益',
  percent: '利率',
  scale: '平账',
  briefcase: '商务',
};

export function normalizeIconName(iconName: string): string {
  return ICON_ALIASES[iconName] ?? iconName;
}

export function getIconLabel(iconName: string): string {
  const canonical = normalizeIconName(iconName);
  return ICON_LABELS[canonical] ?? ICON_LABELS[iconName] ?? iconName;
}

export function getCategoryIcon(iconName: string): React.FC<CategoryIconProps> {
  return ICON_MAP[iconName] || DefaultQuestionIcon;
}
