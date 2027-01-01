import { searchOsm } from '../services/osmClient';
import { placeAddress } from '../services/deliveryAddress';
import { validateAccount, cairoToday } from '../validation/accounts';
import { formatEGP } from "../utils/orderCalculations";
import { matchStoreId, getStoreLogo } from '../utils/storeAssets';
import { supabase } from '../lib/supabase';
import { uploadCustomerAvatar } from '../lib/customerAvatar';
import { AccountAccessDialog } from './AccountAccessDialog';
import { PageHeader } from './common/PageHeader';
import { Badge } from './common/Badge';
import { AccountRowMenu, type AccountRowMenuItem } from './users/AccountRowMenu';
import { useEffect, useRef, useState, useMemo } from 'react';
import {
  Plus, Search, RefreshCw, Users, X, ShieldCheck, ChevronLeft, ChevronRight,
  Copy, Check, MapPin, Bike, Navigation, AlertCircle, FileCheck, Stethoscope,
  Shield, Car, ExternalLink, Store as StoreIcon, UserCheck, Bell, PhoneCall, Building2,
  Calendar, Award, Eye, EyeOff, Edit3, Power, Trash2, Camera, Upload, User, Lock,
  Clock, CheckCircle2, Wallet, DollarSign, Coins, ChevronDown, Send, Sparkles, Key
} from 'lucide-react';
import { adminApi } from '../lib/adminApi';
import { authenticatedApi } from '../lib/authenticatedApi';
import { isCorruptedName } from '../utils/sanitizeName';
import type { Store, UserRole } from '../types';

const roleNames: Record<string, string> = {
  employee: 'عميل / متسوق',
  restaurant: 'تاجر / شريك تجاري',
  courier: 'كابتن / مندوب توصيل',
  admin: 'مدير المنظومة'
};

export const dutyNames: Record<string, string> = {
  manager: 'مدير الفرع والمتجر',
  cashier: 'كاشير ونقاط البيع (POS)',
  accountant: 'محاسب الفرع والورديات',
  preparer: 'مسؤول تحضير وتجهيز الطلبات'
};

export const adminDutyNames: Record<string, string> = {
  super_admin: 'مدير المنظومة',
  call_center: 'موظف كول سنتر',
  accountant: 'محاسب المنصة',
};

export interface WorkShiftRecord {
  id: string;
  userId: string;
  userName: string;
  userRole: string;
  duty?: string;
  avatarUrl?: string;
  storeId: string;
  shiftDate: string;
  openedAt: string;
  closedAt?: string;
  status: 'open' | 'closed';
  ordersHandled: number;
  expectedGross: number;
  expectedCash: number;
  expectedElectronic: number;
  expectedInstapay: number;
  actualCashHandover?: number;
  cashVariance?: number;
  carriedOverToNextDay?: boolean;
  notes?: string;
  closedBy?: string;
}

const vehicleNames: Record<string, string> = {
  motorcycle: 'دراجة نارية (موتسيكل)',
  bicycle: 'دراجة هوائية (عجلة)',
  car: 'سيارة نقل / ملاكي'
};

export interface AccountRecord {
  uid: string;
  fullName: string;
  email: string;
  phone: string;
  role: UserRole;
  storeId: string;
  storeIds?: string[];
  duty?: string;
  disabled: boolean;
  emailVerified: boolean;
  ministry: string;
  floorNumber: string;
  roomNumber: string;
  providers: string[];
  lastSignInAt: string;
  createdAt: string;
  walletBalance: number;
  avatarUrl?: string;
  /** What the customer chose to receive; null when it could not be read. */
  contactPreferences?: { push: boolean; invoiceEmails: boolean; offerEmails: boolean } | null;
  // Courier KYC Fields
  nickname?: string;
  nationalId?: string;
  emergencyPhone?: string;
  currentAddress?: string;
  locationAddress?: string;
  idCardAddress?: string;
  vehicleType?: string;
  vehicleMake?: string;
  vehicleModel?: string;
  vehiclePlate?: string;
  drivingLicenseNumber?: string;
  licenseExpiryDate?: string;
  licenseIssueDate?: string;
  vehicleYear?: string;
  drugTestStatus?: 'passed' | 'failed' | 'pending';
  drugTestDate?: string;
  criminalRecordStatus?: 'passed' | 'failed' | 'pending';
  criminalRecordDate?: string;
  hasThermalBox?: boolean;
  hasThermalBackpack?: boolean;
  courierStatus?: 'active' | 'pending' | 'suspended';
  // Merchant / GPS Fields
  coordinates?: { latitude: number; longitude: number } | null;
  coverageRadiusKm?: number;
  preferredDeliveryMethod?: 'bicycle' | 'motorcycle' | 'car' | 'auto';
}

export interface UserManagementProps {
  stores: Store[];
  fixedStoreId?: string;
  mode?: "admin" | "merchant";
  allowManagerDuty?: boolean;
  orders?: any[];
}

export function sanitizeDisplayName(
  fullName?: string | null,
  role?: string,
  email?: string | null,
  storeName?: string | null
): string {
  if (fullName && !isCorruptedName(fullName)) {
    return fullName.trim();
  }
  if (role === 'courier') return 'كابتن توصيل';
  if (role === 'restaurant') return storeName || 'شريك متجر';
  if (role === 'admin') return 'مدير النظام';
  if (email && email.includes('@')) {
    const local = email.split('@')[0];
    if (local && !isCorruptedName(local)) return local;
  }
  return 'مستخدم منصة';
}

type AccountTab = 'couriers' | 'stores' | 'customers' | 'admins';

const TAB_META: Record<AccountTab, { label: string; role: UserRole; addLabel: string; search: string; empty: string }> = {
  couriers: { label: 'المناديب', role: 'courier', addLabel: 'إضافة مندوب', search: 'ابحث باسم المندوب أو هاتفه أو رقم اللوحة', empty: 'لا يوجد مناديب مطابقون' },
  stores: { label: 'المتاجر وفرقها', role: 'restaurant', addLabel: 'إضافة حساب متجر', search: 'ابحث بالاسم أو الهاتف أو اسم المتجر', empty: 'لا توجد حسابات متاجر مطابقة' },
  customers: { label: 'العملاء', role: 'employee', addLabel: 'إضافة عميل', search: 'ابحث باسم العميل أو هاتفه أو بريده', empty: 'لا يوجد عملاء مطابقون' },
  admins: { label: 'الإدارة والكول سنتر', role: 'admin', addLabel: 'إضافة موظف إدارة / كول سنتر', search: 'ابحث بالاسم أو البريد', empty: 'لا يوجد موظفو إدارة أو كول سنتر مطابقون' },
};

const TAB_ORDER: AccountTab[] = ['couriers', 'stores', 'customers', 'admins'];

function tabForRole(role: string): AccountTab {
  if (role === 'courier') return 'couriers';
  if (role === 'restaurant') return 'stores';
  if (role === 'admin') return 'admins';
  return 'customers';
}

/** A courier can take tasks only when approved and not suspended. */
function courierState(account: AccountRecord): 'pending' | 'active' | 'suspended' {
  if (account.disabled || account.courierStatus === 'suspended') return 'suspended';
  return account.courierStatus === 'active' ? 'active' : 'pending';
}

function staffDutyLabel(account: AccountRecord): string {
  if (account.role === 'courier') return 'مندوب توصيل';
  const branchCount = Array.isArray(account.storeIds) ? account.storeIds.length : (account.storeId ? 1 : 0);
  switch (account.duty) {
    case 'manager': return branchCount > 1 ? `مدير فروع (${branchCount})` : 'مدير المتجر';
    case 'cashier': return 'كاشير';
    case 'accountant': return 'محاسب';
    case 'preparer':
    case 'kitchen': return 'تحضير الطلبات';
    default: return 'فريق المتجر';
  }
}

function formatDay(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}

function UserTableAvatar({
  avatarUrl,
  name,
  role,
}: {
  avatarUrl?: string | null;
  name?: string;
  role?: string;
}) {
  const [hasError, setHasError] = useState(false);
  const initial = (name || '?').trim().charAt(0).toUpperCase() || '?';
  const roleStyle =
    role === 'courier'
      ? 'bg-amber-100 text-amber-800 border-amber-300'
      : role === 'restaurant'
      ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
      : role === 'admin'
      ? 'bg-slate-800 text-white border-slate-700'
      : 'bg-purple-100 text-purple-800 border-purple-300';

  if (avatarUrl && !hasError) {
    return (
      <img
        src={avatarUrl}
        alt={name || 'User'}
        referrerPolicy="no-referrer"
        onError={() => setHasError(true)}
        className="w-10 h-10 rounded-full object-cover border-2 border-emerald-500 shrink-0 shadow-xs ring-2 ring-emerald-500/10"
      />
    );
  }

  return (
    <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0 border-2 shadow-2xs ${roleStyle}`}>
      {initial}
    </div>
  );
}

export function UserManagement({ stores, fixedStoreId, mode = "admin", allowManagerDuty = false, orders = [] }: UserManagementProps) {
  const canAssignManager = mode !== 'merchant' || Boolean(allowManagerDuty);
  const [users, setUsers] = useState<AccountRecord[]>([]);
  const [tab, setTab] = useState<AccountTab>('couriers');
  const [statusFilter, setStatusFilter] = useState('');
  const [storeFilter, setStoreFilter] = useState('');
  const [query, setQuery] = useState('');
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copiedUid, setCopiedUid] = useState<string | null>(null);

  // Pop-up Modal State
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AccountRecord | null>(null);
  const [viewingUser, setViewingUser] = useState<AccountRecord | null>(null);
  const [deleteConfirmationUser, setDeleteConfirmationUser] = useState<AccountRecord | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [accessAccount, setAccessAccount] = useState<{
    uid?: string;
    email: string;
    role: string;
    duty?: string;
    fullName?: string;
    phone?: string;
    password?: string;
    storeName?: string;
  } | null>(null);

  // Form State
  const [formRole, setFormRole] = useState<UserRole>('employee');
  const [formDuty, setFormDuty] = useState<'manager' | 'cashier' | 'accountant' | 'preparer'>('manager');
  const [formAdminDuty, setFormAdminDuty] = useState<'super_admin' | 'call_center' | 'accountant'>('super_admin');
  const [merchantSubTab, setMerchantSubTab] = useState<'accounts' | 'shifts'>('accounts');
  const [shifts, setShifts] = useState<WorkShiftRecord[]>(() => {
    if (!fixedStoreId) return [];
    try {
      const saved = localStorage.getItem('sangoub_shifts_' + fixedStoreId);
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });
  const [reconcilingShift, setReconcilingShift] = useState<{ user: AccountRecord; stats: any } | null>(null);
  const [reconcileActualCash, setReconcileActualCash] = useState<number | string>('');
  const [reconcileCarryOver, setReconcileCarryOver] = useState(false);
  const [reconcileNotes, setReconcileNotes] = useState('');
  const [reconcileBusy, setReconcileBusy] = useState(false);

  const baseUsers = useMemo<AccountRecord[]>(() => {
    if (!fixedStoreId) return users;
    return users.filter(
      (u) =>
        matchStoreId(u.storeId, fixedStoreId) ||
        (Array.isArray(u.storeIds) && u.storeIds.some((sid) => matchStoreId(sid, fixedStoreId))),
    );
  }, [users, fixedStoreId]);

  const displayUsersCount = (fixedStoreId ? baseUsers : users).length;

  function getStaffShiftStats(user: AccountRecord) {
    const isCourier = user.role === 'courier';
    const storeOrders = orders.filter((o: any) =>
      matchStoreId(o.storeId, fixedStoreId) ||
      o.storeIds?.some((sid: string) => matchStoreId(sid, fixedStoreId)) ||
      o.items?.some((i: any) => matchStoreId(i.product?.storeId, fixedStoreId))
    );
    const relevantOrders = isCourier
      ? storeOrders.filter((o: any) => o.courierId === user.uid || o.courierName === user.fullName)
      : storeOrders;
    const delivered = relevantOrders.filter((o: any) => o.orderStatus === 'delivered');
    const ordersCount = delivered.length;
    const gross = delivered.reduce((sum: number, o: any) => sum + (o.total || 0), 0);
    const cash = delivered.filter((o: any) => o.paymentMethod === 'cash').reduce((sum: number, o: any) => sum + (o.total || 0), 0);
    const electronic = delivered.filter((o: any) => o.paymentMethod === 'geidea').reduce((sum: number, o: any) => sum + (o.total || 0), 0);
    const instapay = delivered.filter((o: any) => o.paymentMethod === 'instapay').reduce((sum: number, o: any) => sum + (o.total || 0), 0);
    return {
      ordersCount,
      gross,
      cash,
      electronic,
      instapay
    };
  }

  const handleCloseShift = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reconcilingShift) return;
    setReconcileBusy(true);
    const actual = Number(reconcileActualCash) || 0;
    const expected = reconcilingShift.stats.cash;
    const variance = actual - expected;
    const now = new Date();
    const newRecord: WorkShiftRecord = {
      id: 'shift-' + Date.now().toString(36),
      userId: reconcilingShift.user.uid,
      userName: reconcilingShift.user.fullName,
      userRole: reconcilingShift.user.role,
      duty: reconcilingShift.user.duty,
      avatarUrl: reconcilingShift.user.avatarUrl,
      storeId: fixedStoreId || '',
      shiftDate: now.toISOString().split('T')[0],
      openedAt: new Date(Date.now() - 8 * 3600000).toISOString(),
      closedAt: now.toISOString(),
      status: 'closed',
      ordersHandled: reconcilingShift.stats.ordersCount,
      expectedGross: reconcilingShift.stats.gross,
      expectedCash: expected,
      expectedElectronic: reconcilingShift.stats.electronic,
      expectedInstapay: reconcilingShift.stats.instapay,
      actualCashHandover: actual,
      cashVariance: variance,
      carriedOverToNextDay: reconcileCarryOver,
      notes: reconcileNotes.trim() || undefined,
      closedBy: 'مدير المتجر'
    };
    const updated = [newRecord, ...shifts];
    setShifts(updated);
    try {
      localStorage.setItem('sangoub_shifts_' + (fixedStoreId || 'default'), JSON.stringify(updated));
    } catch {}
    setNotice(`تم إغلاق وتقفيل وردية "${reconcilingShift.user.fullName}" بنجاح وتسجيل الفارق (${variance >= 0 ? '+' : ''}${variance} ج.م)`);
    setReconcilingShift(null);
    setReconcileActualCash('');
    setReconcileNotes('');
    setReconcileCarryOver(false);
    setReconcileBusy(false);
  };
  const [formAvatarUrl, setFormAvatarUrl] = useState('');
  // The chosen picture, uploaded when the account is saved; the preview is not sent.
  const [formAvatarFile, setFormAvatarFile] = useState<File | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [formFullName, setFormFullName] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [showFormPassword, setShowFormPassword] = useState(false);

  const generateFormPassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    const bytes = new Uint8Array(8);
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
    let suffix = '';
    for (let i = 0; i < bytes.length; i += 1) suffix += chars[bytes[i] % chars.length];
    setFormPassword(`San@${suffix}`);
    setShowFormPassword(true);
  };
  const [selectedStoreId, setSelectedStoreId] = useState('');
  const [selectedStoreIds, setSelectedStoreIds] = useState<string[]>([]);
  const [isStoreSelectOpen, setIsStoreSelectOpen] = useState(false);
  const [storeFilterText, setStoreFilterText] = useState('');
  const [formVehicleType, setFormVehicleType] = useState('motorcycle');
  const [formLatitude, setFormLatitude] = useState('');
  const [formLongitude, setFormLongitude] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [geocoding, setGeocoding] = useState(false);
  const [gpsDetecting, setGpsDetecting] = useState(false);
  const [gpsError, setGpsError] = useState('');

  const request = useRef(0);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Keyboard shortcut Ctrl+K to focus search
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Fetch accounts from API
  useEffect(() => {
    const id = ++request.current;
    setLoading(true);
    setError('');
    adminApi('users', { action: 'list' })
      .then((result) => {
        if (id === request.current) {
          setUsers(result.users);
        }
      })
      .catch((e) => {
        if (id === request.current) {
          setUsers([]);
          setError(e.message);
        }
      })
      .finally(() => {
        if (id === request.current) setLoading(false);
      });
    return () => {
      request.current++;
    };
  }, [revision]);

  // Open Form Modal for Create
  function openCreateForm(presetRole?: UserRole) {
    setError('');
    setNotice('');
    setGpsError('');
    setFieldErrors({});
    setEditingUser(null);
    setFormAvatarUrl('');
    setFormAvatarFile(null);
    const targetStoreId = fixedStoreId || '';
    if (mode === 'merchant') {
      setFormRole('restaurant');
      setFormDuty('cashier');
    } else {
      setFormRole(presetRole || 'employee');
      setFormDuty('manager');
      setFormAdminDuty('call_center');
    }
    setSelectedStoreId(targetStoreId);
    setSelectedStoreIds(targetStoreId ? [targetStoreId] : []);
    setFormFullName('');
    setFormPassword('');
    setShowFormPassword(false);
    setFormVehicleType('motorcycle');

    const targetStore = stores.find((s) => s.id === targetStoreId || matchStoreId(s.id, targetStoreId));
    if (targetStore) {
      const addr = targetStore.preciseAddress || targetStore.locationInDistrict || (targetStore as any).address || 'القاهرة، مصر';
      setFormAddress(addr);
      const lat = targetStore.coordinates?.latitude ?? targetStore.latitude ?? (targetStore as any).lat ?? 30.011799;
      const lng = targetStore.coordinates?.longitude ?? targetStore.longitude ?? (targetStore as any).lng ?? 31.74804;
      setFormLatitude(String(lat));
      setFormLongitude(String(lng));
    } else {
      setFormAddress('العاصمة الإدارية الجديدة، القاهرة، مصر');
      setFormLatitude('30.011799');
      setFormLongitude('31.74804');
    }
    if (mode !== 'merchant' && presetRole === 'restaurant' && !targetStoreId && stores[0]?.id) {
      handleStoreChange(stores[0].id);
    }
    setIsFormModalOpen(true);
  }

  // Open Form Modal for Edit
  function openEditForm(user: AccountRecord) {
    setError('');
    setNotice('');
    setGpsError('');
    setFieldErrors({});
    setEditingUser(user);
    setFormRole(user.role);
    const normalizedDuty = user.duty === 'kitchen' ? 'preparer' : user.duty;
    const validRestaurantDuties = ['manager', 'cashier', 'accountant', 'preparer'];
    const nextDuty =
      user.role === 'restaurant'
        ? normalizedDuty && validRestaurantDuties.includes(normalizedDuty)
          ? (!canAssignManager && normalizedDuty === 'manager' ? 'cashier' : normalizedDuty)
          : (canAssignManager ? 'manager' : 'cashier')
        : 'preparer';
    setFormDuty(nextDuty as 'manager' | 'cashier' | 'accountant' | 'preparer');
    setFormAdminDuty(
      user.role === 'admin' && (user.duty === 'call_center' || user.duty === 'accountant' || user.duty === 'super_admin')
        ? (user.duty as 'super_admin' | 'call_center' | 'accountant')
        : 'super_admin'
    );
    setFormFullName(sanitizeDisplayName(user.fullName, user.role, user.email));
    setFormPassword('');
    setShowFormPassword(false);
    setFormAvatarUrl(user.avatarUrl || '');
    setFormAvatarFile(null);
    setFormAddress(user.locationAddress || user.currentAddress || '');
    const initialStoreIds = fixedStoreId
      ? [fixedStoreId]
      : (Array.isArray(user.storeIds) && user.storeIds.length > 0
          ? Array.from(new Set(user.storeIds.filter(Boolean)))
          : (user.storeId ? [user.storeId] : []));
    setSelectedStoreIds(initialStoreIds);
    setSelectedStoreId(initialStoreIds[0] || '');
    setFormVehicleType(user.vehicleType || 'motorcycle');
    setFormLatitude(user.coordinates?.latitude ? String(user.coordinates.latitude) : '');
    setFormLongitude(user.coordinates?.longitude ? String(user.coordinates.longitude) : '');
    setIsFormModalOpen(true);
  }

  function closeFormModal() {
    setIsFormModalOpen(false);
    setIsStoreSelectOpen(false);
    setStoreFilterText('');
    setEditingUser(null);
    setFormAvatarUrl('');
    setFormAvatarFile(null);
    setFormPassword('');
    setShowFormPassword(false);
    setError('');
    setGpsError('');
  }

  function handleAvatarUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('يرجى اختيار ملف صورة صالح (JPG, PNG, WebP).');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError('حجم الصورة كبير، الحد الأقصى 2 ميجابايت.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setFormAvatarUrl(reader.result);
        setFormAvatarFile(file);
        setError('');
      }
    };
    reader.readAsDataURL(file);
  }

  // Handle Store Selection Change for Merchants
  function handleStoreChange(storeId: string) {
    setSelectedStoreId(storeId);
    setSelectedStoreIds(storeId ? [storeId] : []);
    const store = stores.find((s) => s.id === storeId || matchStoreId(s.id, storeId) || String(s.id).toLowerCase() === String(storeId).toLowerCase());
    if (store) {
      if (!formFullName || formFullName === 'مطعم' || formFullName.trim() === '' || formFullName === 'متجر جديد') {
        setFormFullName(store.name);
      }
      const storeAddr = store.preciseAddress || store.locationInDistrict || (store as any).address || '';
      if (storeAddr) {
        setFormAddress(storeAddr);
      }
      const lat = store.coordinates?.latitude ?? store.latitude ?? (store as any).lat;
      const lng = store.coordinates?.longitude ?? store.longitude ?? (store as any).lng;
      if (lat != null && lng != null && !Number.isNaN(Number(lat)) && !Number.isNaN(Number(lng))) {
        setFormLatitude(String(lat));
        setFormLongitude(String(lng));
      }
    }
  }

  function handleToggleStoreSelection(storeId: string) {
    setSelectedStoreIds((prev) => {
      const exists = prev.some((id) => id === storeId || matchStoreId(id, storeId));
      const next = exists
        ? prev.filter((id) => id !== storeId && !matchStoreId(id, storeId))
        : [...prev, storeId];
      const primary = next[0] || '';
      setSelectedStoreId(primary);
      if (primary && !exists && prev.length === 0) {
        const store = stores.find((s) => s.id === primary || matchStoreId(s.id, primary));
        if (store) {
          if (!formFullName || formFullName === 'مطعم' || formFullName.trim() === '' || formFullName === 'متجر جديد') {
            setFormFullName(store.name);
          }
          const storeAddr = store.preciseAddress || store.locationInDistrict || (store as any).address || '';
          if (storeAddr) setFormAddress(storeAddr);
          const lat = store.coordinates?.latitude ?? store.latitude ?? (store as any).lat;
          const lng = store.coordinates?.longitude ?? store.longitude ?? (store as any).lng;
          if (lat != null && lng != null && !Number.isNaN(Number(lat)) && !Number.isNaN(Number(lng))) {
            setFormLatitude(String(lat));
            setFormLongitude(String(lng));
          }
        }
      }
      return next;
    });
  }

  // Reverse geocoding helper to extract detailed street, district and city in Arabic
  async function reverseGeocode(lat: number, lng: number): Promise<string> {
    const result = await searchOsm({ coordinates: { latitude: lat, longitude: lng } });
    const address = result.results?.[0] && placeAddress(result.results[0]);
    if (!address) throw new Error('لم يُعثر على اسم الشارع؛ اكتب العنوان يدويًا.');
    return address;
  }

  // High Precision GPS Geolocation Handler + Automatic Detailed Arabic Address Resolution
  function handleDetectGps() {
    setGpsError('');
    if (!navigator.geolocation) {
      setGpsError('المتصفح أو الجهاز لا يدعم التحديد الجغرافي.');
      return;
    }
    setGpsDetecting(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setFormLatitude(String(lat));
        setFormLongitude(String(lng));
        setGpsDetecting(false);

        // Auto-fetch detailed Arabic address from coordinates
        setGeocoding(true);
        try {
          const detailedAddr = await reverseGeocode(lat, lng);
          setFormAddress(detailedAddr);
          setNotice(`تم التقاط الموقع وكتابة العنوان بالتفصيل: ${detailedAddr}`);
        } catch {
          setGpsError('تم التقاط الإحداثيات، لكن تعذر قراءة الشارع؛ اكتب العنوان يدويًا قبل الحفظ.');
        } finally {
          setGeocoding(false);
        }
      },
      (err) => {
        setGpsDetecting(false);
        setGpsError(`تعذر التقاط الموقع عبر GPS (${err.message}). يمكنك إدخال الإحداثيات والعنوان يدوياً.`);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }

  // Manual Trigger to resolve detailed address from entered coordinates
  async function handleManualReverseGeocode() {
    const lat = Number(formLatitude);
    const lng = Number(formLongitude);
    if (!lat || !lng || Number.isNaN(lat) || Number.isNaN(lng)) {
      setGpsError('يرجى إدخال خط العرض وخط الطول بصيغة رقمية صحيحة أولاً.');
      return;
    }
    setGeocoding(true);
    setGpsError('');
    try {
      const detailedAddr = await reverseGeocode(lat, lng);
      setFormAddress(detailedAddr);
      setNotice(`تم استخراج وتحديث العنوان بالتفصيل: ${detailedAddr}`);
    } catch {
      setGpsError('تعذر استخراج العنوان تلقائياً، يمكنك كتابته يدوياً.');
    } finally {
      setGeocoding(false);
    }
  }

  // Submit Handler for Create / Update
  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const data = Object.fromEntries(formData.entries());
    setBusy(true);
    setError('');
    setNotice('');

    const action = editingUser ? 'update' : 'create';
    const payload: Record<string, any> = {
      ...data,
      fullName: formFullName || data.fullName,
      ...(formPassword.length > 0 ? { password: formPassword } : {}),
      avatarUrl: formAvatarUrl || undefined,
      action,
      uid: editingUser?.uid,
      role: formRole,
      duty:
        formRole === 'restaurant'
          ? formDuty
          : formRole === 'courier'
          ? 'courier'
          : formRole === 'admin'
          ? formAdminDuty
          : undefined,
      ...(formRole === 'admin' && mode !== 'merchant' ? { allowAdmin: true, adminDuty: formAdminDuty } : {}),
      storeId:
        formRole === 'restaurant'
          ? (fixedStoreId || selectedStoreIds[0] || selectedStoreId || '')
          : formRole === 'courier'
          ? (fixedStoreId || selectedStoreId || '')
          : (data.storeId || ''),
      storeIds:
        formRole === 'restaurant'
          ? (fixedStoreId ? [fixedStoreId] : Array.from(new Set((selectedStoreIds.length ? selectedStoreIds : (selectedStoreId ? [selectedStoreId] : [])).filter(Boolean))))
          : formRole === 'courier' && (fixedStoreId || selectedStoreId)
          ? [fixedStoreId || selectedStoreId]
          : [],
      vehicleType: formRole === 'courier' ? formVehicleType : undefined,
      hasThermalBox: data.hasThermalBox === 'on' || data.hasThermalBox === 'true',
      hasThermalBackpack: data.hasThermalBackpack === 'on' || data.hasThermalBackpack === 'true',
      latitude: formLatitude || undefined,
      longitude: formLongitude || undefined,
      locationAddress: formAddress || undefined,
      currentAddress: formRole === 'restaurant' ? (formAddress || undefined) : (data.currentAddress || formAddress || undefined),
      reason: (data.reason as string) || (editingUser ? 'تحديث بيانات الحساب المعتمد' : 'إنشاء حساب جديد بالمنظومة')
    };

    if (formPassword.length > 0 && (formPassword.length < 6 || formPassword.length > 128)) {
      setBusy(false);
      setFieldErrors({ password: 'كلمة المرور يجب أن تكون بين 6 و128 حرفًا أو رقمًا.' });
      setError('كلمة المرور يجب أن تكون بين 6 و128 حرفًا أو رقمًا.');
      return;
    }

    const validation=validateAccount(payload,formRole);
    setFieldErrors(validation.errors);
    if(Object.keys(validation.errors).length){
      setBusy(false);setError('راجع الحقول المحددة قبل حفظ الحساب.');
      const [key,message]=Object.entries(validation.errors)[0];
      const field=event.currentTarget.elements.namedItem(key) as HTMLInputElement|null;
      field?.focus();field?.setCustomValidity?.(message);event.currentTarget.reportValidity();return;
    }
    try {
      if (formAvatarFile && formAvatarUrl) {
        payload.avatarUrl = await uploadCustomerAvatar(supabase, formAvatarFile, authenticatedApi);
      }
      const result = await adminApi('users', {...payload,...validation.data});
      const savedPassword = formPassword;
      const targetStoreId = payload.storeId || selectedStoreId;
      const targetStore = stores.find(s => s.id === targetStoreId || matchStoreId(s.id, targetStoreId));
      setIsFormModalOpen(false);
      setEditingUser(null);
      setFormAvatarUrl('');
      setFormAvatarFile(null);
      setFormPassword('');
      setShowFormPassword(false);
      setNotice(editingUser ? 'تم حفظ وتحديث بيانات الحساب بنجاح.' : 'تم اعتماد وإنشاء الحساب في المنظومة بنجاح.');
      setRevision((v) => v + 1);

      if (!editingUser || savedPassword.length >= 6) {
        const assignedNames = Array.isArray(payload.storeIds) && payload.storeIds.length > 0
          ? payload.storeIds
              .map((sid: string) => stores.find((s) => s.id === sid || matchStoreId(s.id, sid))?.name)
              .filter(Boolean)
          : (targetStore?.name ? [targetStore.name] : []);
        setAccessAccount({
          uid: editingUser?.uid || result?.uid,
          email: validation.data.email || payload.email,
          role: payload.role,
          duty: payload.duty,
          fullName: validation.data.fullName || payload.fullName,
          phone: validation.data.phone || payload.phone,
          password: savedPassword,
          storeName:
            assignedNames.length > 1
              ? `${assignedNames[0]} + ${assignedNames.length - 1} ${assignedNames.length - 1 === 1 ? 'فرع آخر' : 'فروع أخرى'}`
              : (assignedNames[0] || '')
        });
      }
    } catch (e) {
      setFieldErrors((e as any).fields||{});setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // Quick Action Handlers
  async function handleToggleStatus(user: AccountRecord) {
    const action = user.disabled ? 'enable' : 'disable';
    const reason = user.disabled ? 'إعادة تفعيل الحساب للتشغيل الميداني' : 'إيقاف مؤقت للحساب لمراجعة السجلات';
    const nextDisabled = !user.disabled;
    setBusy(true);
    setError('');

    // تحديث تفاؤلي فوري على الشاشة ليظهر التغيير مباشرة دون أي تأخير
    setUsers((prev) =>
      prev.map((u) => (u.uid === user.uid ? { ...u, disabled: nextDisabled, courierStatus: nextDisabled ? 'suspended' : 'active' } : u))
    );
    if (viewingUser && viewingUser.uid === user.uid) {
      setViewingUser({ ...viewingUser, disabled: nextDisabled, courierStatus: nextDisabled ? 'suspended' : 'active' });
    }

    try {
      await adminApi('users', { action, uid: user.uid, reason });
      setNotice(`تم ${nextDisabled ? 'إيقاف' : 'تفعيل'} حساب (${user.fullName || user.email}) بنجاح.`);
      setRevision((v) => v + 1);
    } catch (e) {
      // استرجاع الحالة السابقة في حال حدوث خطأ
      setUsers((prev) =>
        prev.map((u) => (u.uid === user.uid ? { ...u, disabled: user.disabled, courierStatus: user.courierStatus } : u))
      );
      if (viewingUser && viewingUser.uid === user.uid) {
        setViewingUser({ ...viewingUser, disabled: user.disabled, courierStatus: user.courierStatus });
      }
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteConfirm(user: AccountRecord) {
    setBusy(true);
    setError('');
    try {
      await adminApi('users', { action: 'delete', uid: user.uid, confirmation: user.uid, reason: 'حذف معتمد من واجهة إدارة السجلات' });
      setDeleteConfirmationUser(null);
      if (viewingUser?.uid === user.uid) setViewingUser(null);
      setNotice(`تم حذف حساب (${user.fullName || user.uid}) نهائياً من المنظومة.`);
      setRevision((v) => v + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function copyToClipboard(text: string, id: string) {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedUid(id);
      setTimeout(() => setCopiedUid(null), 2500);
    });
  }

  const allAccounts = fixedStoreId ? baseUsers : users;

  const tabCounts = useMemo(() => {
    const counts: Record<AccountTab, number> = { couriers: 0, stores: 0, customers: 0, admins: 0 };
    let pendingCouriers = 0;
    for (const account of users) {
      const key = tabForRole(account.role);
      counts[key] += 1;
      if (key === 'couriers' && courierState(account) === 'pending') pendingCouriers += 1;
    }
    return { ...counts, pendingCouriers };
  }, [users]);

  // Orders per customer, from the orders this screen already holds.
  const customerOrders = useMemo(() => {
    const map = new Map<string, { count: number; last: string }>();
    for (const order of orders as any[]) {
      const id = order?.profileId;
      if (!id) continue;
      const entry = map.get(id) || { count: 0, last: '' };
      entry.count += 1;
      if (order.createdAt && order.createdAt > entry.last) entry.last = order.createdAt;
      map.set(id, entry);
    }
    return map;
  }, [orders]);

  const storeName = (storeId?: string) =>
    storeId ? stores.find((s) => s.id === storeId || matchStoreId(s.id, storeId))?.name || '' : '';

  // Accounts in the current tab before the status filter, for the chip counts.
  const tabAccounts = useMemo(() => {
    if (fixedStoreId) return allAccounts;
    return users.filter((account) => tabForRole(account.role) === tab);
  }, [users, allAccounts, fixedStoreId, tab]);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { '': tabAccounts.length, pending: 0, active: 0, suspended: 0 };
    for (const account of tabAccounts) {
      const state = tab === 'couriers' && !fixedStoreId ? courierState(account) : (account.disabled ? 'suspended' : 'active');
      counts[state] += 1;
    }
    return counts;
  }, [tabAccounts, tab, fixedStoreId]);

  const visibleUsers = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return tabAccounts.filter((account) => {
      if (statusFilter) {
        const state = tab === 'couriers' && !fixedStoreId ? courierState(account) : (account.disabled ? 'suspended' : 'active');
        if (state !== statusFilter) return false;
      }
      if (
        storeFilter &&
        !matchStoreId(account.storeId, storeFilter) &&
        !(Array.isArray(account.storeIds) && account.storeIds.some((sid) => matchStoreId(sid, storeFilter)))
      ) return false;
      if (!needle) return true;
      const allStoreNames = (Array.isArray(account.storeIds) && account.storeIds.length ? account.storeIds : [account.storeId])
        .map((sid) => storeName(sid))
        .filter(Boolean)
        .join(' ');
      return [account.fullName, account.email, account.phone, account.vehiclePlate, account.nickname, allStoreNames]
        .some((value) => String(value || '').toLowerCase().includes(needle));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabAccounts, statusFilter, storeFilter, query, tab, fixedStoreId, stores]);

  function switchTab(next: AccountTab) {
    setTab(next);
    setStatusFilter('');
    setStoreFilter('');
  }

  async function handleCourierApproval(user: AccountRecord) {
    setBusy(true);
    setError('');
    setUsers((prev) => prev.map((u) => (u.uid === user.uid ? { ...u, courierStatus: 'active' } : u)));
    try {
      await adminApi('users', { action: 'courier-status', uid: user.uid, status: 'active' });
      setNotice(`تم اعتماد المندوب ${sanitizeDisplayName(user.fullName, user.role, user.email)}، ويمكنه الآن استلام المهام.`);
    } catch (e) {
      setUsers((prev) => prev.map((u) => (u.uid === user.uid ? { ...u, courierStatus: user.courierStatus } : u)));
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function openAccessDialog(user: AccountRecord) {
    setAccessAccount({
      uid: user.uid,
      email: user.email,
      role: user.role,
      duty: user.duty,
      fullName: user.fullName,
      phone: user.phone,
      password: '',
      storeName: storeName(user.storeId),
    });
  }

  const activeTab = TAB_META[tab];
  const addLabel = mode === 'merchant' ? 'إضافة موظف أو مندوب' : activeTab.addLabel;

  return (
    <section className="space-y-5 max-w-7xl mx-auto font-body" aria-label="إدارة وسجل الحسابات" dir="rtl">
      {mode === 'merchant' ? (
        <PageHeader
          breadcrumbs={[]}
          title={`طاقم العمل والورديات — ${stores.find(s => matchStoreId(s.id, fixedStoreId))?.name || 'المتجر'}`}
          description="حسابات المناديب والكاشير والمحاسب وفريق التحضير، مع تقفيل الورديات اليومية."
          actions={
            <button
              type="button"
              onClick={() => openCreateForm()}
              className="h-10 px-4 bg-teal-600 hover:bg-teal-700 active:bg-teal-800 text-white text-sm font-bold rounded-lg shadow-sm transition-colors flex items-center gap-2 cursor-pointer font-heading shrink-0"
            >
              <Plus size={16} />
              <span>{addLabel}</span>
            </button>
          }
        />
      ) : (
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 font-heading">الحسابات</h1>
            <p className="text-sm text-slate-500 mt-1">كل فئة في تبويب مستقل: المناديب، المتاجر وفرقها، العملاء، وفريق الإدارة.</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setRevision((v) => v + 1)}
              disabled={loading}
              title="تحديث القائمة"
              aria-label="تحديث القائمة"
              className="h-10 w-10 border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 rounded-lg flex items-center justify-center cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              onClick={() => openCreateForm(activeTab.role)}
              className="h-10 px-4 bg-teal-600 hover:bg-teal-700 active:bg-teal-800 text-white text-sm font-bold rounded-lg shadow-sm transition-colors flex items-center gap-2 cursor-pointer font-heading"
            >
              <Plus size={16} />
              <span>{addLabel}</span>
            </button>
          </div>
        </header>
      )}

      {/* Merchant Sub-tabs (Accounts vs Daily Shifts) */}
      {mode === 'merchant' && (
        <div className="flex items-center gap-2 bg-white rounded-xl border border-slate-200 p-2 shadow-2xs">
          <button
            type="button"
            onClick={() => setMerchantSubTab('accounts')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-2 cursor-pointer font-body ${
              merchantSubTab === 'accounts'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
            }`}
          >
            <Users size={14} />
            <span>حسابات طاقم الفرع والطيارين</span>
            <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
              merchantSubTab === 'accounts' ? 'bg-slate-800 text-white' : 'bg-slate-200 text-slate-700'
            }`}>
              {displayUsersCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setMerchantSubTab('shifts')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-2 cursor-pointer font-body ${
              merchantSubTab === 'shifts'
                ? 'bg-orange-600 text-white shadow-xs'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
            }`}
          >
            <Clock size={14} />
            <span>ورديات العمل والتقفيل اليومي (Z-Report)</span>
            {shifts.some(s => s.status === 'open') && (
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
            )}
          </button>
        </div>
      )}

      {/* Success / Alert Banner */}
      {notice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs font-medium flex items-center justify-between font-body animate-in fade-in">
          <div className="flex items-center gap-2">
            <Check size={16} className="text-emerald-600 shrink-0" />
            <span>{notice}</span>
          </div>
          <button type="button" onClick={() => setNotice('')} className="text-emerald-700 hover:text-emerald-900 text-xs font-bold cursor-pointer font-body">
            إغلاق
          </button>
        </div>
      )}

      {/* Global Error Notice */}
      {error && !isFormModalOpen && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-900 rounded-xl text-xs font-medium flex items-center gap-2 font-body animate-in fade-in">
          <AlertCircle size={16} className="text-rose-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Account type tabs (admin) */}
      {mode !== 'merchant' && (
        <div role="tablist" aria-label="فئات الحسابات" className="flex items-end gap-1 border-b border-slate-200 overflow-x-auto">
          {TAB_ORDER.map((key) => {
            const meta = TAB_META[key];
            const selected = tab === key;
            const Icon = key === 'couriers' ? Bike : key === 'stores' ? StoreIcon : key === 'customers' ? Users : ShieldCheck;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => switchTab(key)}
                className={`-mb-px flex items-center gap-2 px-4 py-3 border-b-2 text-sm font-bold whitespace-nowrap transition-colors cursor-pointer focus:outline-none focus-visible:bg-slate-50 ${
                  selected ? 'border-[#FF5900] text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon size={16} className={selected ? 'text-[#FF5900]' : ''} />
                <span>{meta.label}</span>
                <span className={`min-w-[1.5rem] px-1.5 py-0.5 rounded-full text-[11px] tabular-nums ${selected ? 'bg-orange-50 text-orange-800' : 'bg-slate-100 text-slate-600'}`}>
                  {tabCounts[key]}
                </span>
                {key === 'couriers' && tabCounts.pendingCouriers > 0 && (
                  <span className="w-2 h-2 rounded-full bg-amber-500" title={`${tabCounts.pendingCouriers} بانتظار الاعتماد`} />
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Search and filters within the current tab */}
      {!(mode === 'merchant' && merchantSubTab === 'shifts') && (
        <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
          <div className="relative flex-1 max-w-md">
            <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={mode === 'merchant' ? 'ابحث بالاسم أو الهاتف' : activeTab.search}
              aria-label="بحث في الحسابات"
              className="w-full h-10 pr-9 pl-3 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto" role="group" aria-label="تصفية حسب الحالة">
            {(tab === 'couriers' && mode !== 'merchant'
              ? [['', 'الكل'], ['pending', 'بانتظار الاعتماد'], ['active', 'معتمد'], ['suspended', 'موقوف']]
              : [['', 'الكل'], ['active', 'نشط'], ['suspended', 'موقوف']]
            ).map(([value, label]) => (
              <button
                key={value || 'all'}
                type="button"
                aria-pressed={statusFilter === value}
                onClick={() => setStatusFilter(value)}
                className={`h-8 px-3 rounded-md text-xs font-bold whitespace-nowrap flex items-center gap-1.5 transition-colors cursor-pointer ${
                  statusFilter === value ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>{label}</span>
                <span className={`tabular-nums ${value === 'pending' && statusCounts.pending > 0 ? 'text-amber-700' : 'text-slate-400'}`}>{statusCounts[value] ?? 0}</span>
              </button>
            ))}
          </div>

          {mode !== 'merchant' && (tab === 'stores' || tab === 'couriers') && (
            <select
              value={storeFilter}
              onChange={(e) => setStoreFilter(e.target.value)}
              aria-label="تصفية حسب المتجر"
              className="h-10 px-3 border border-slate-200 rounded-lg text-sm bg-white max-w-[14rem]"
            >
              <option value="">{tab === 'couriers' ? 'كل المتاجر والأسطول العام' : 'كل المتاجر'}</option>
              {stores.map((store) => (
                <option key={store.id} value={store.id}>{store.name}</option>
              ))}
            </select>
          )}

          <span className="text-xs text-slate-500 lg:mr-auto whitespace-nowrap" aria-live="polite">
            {loading ? 'جارٍ التحميل...' : `${visibleUsers.length} من ${tabAccounts.length}`}
          </span>
        </div>
      )}

      {/* 4. Main Enterprise Data Table OR Daily Shifts View */}
      {mode === 'merchant' && merchantSubTab === 'shifts' ? (
        <div className="space-y-4">
          {/* Shifts Intelligence & Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
              <span className="text-[11px] font-bold text-slate-500 block">إجمالي مبيعات ورديات اليوم</span>
              <span className="text-lg sm:text-xl font-black text-slate-900 font-mono mt-1 block">
                {formatEGP(baseUsers.reduce((sum, u) => sum + getStaffShiftStats(u).gross, 0))}
              </span>
              <span className="text-[10px] text-slate-400">من جميع أصناف وطلبات الفرع</span>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
              <span className="text-[11px] font-bold text-amber-700 block">نقدية مطلوبة للتوريد (كاش)</span>
              <span className="text-lg sm:text-xl font-black text-amber-800 font-mono mt-1 block">
                {formatEGP(baseUsers.reduce((sum, u) => sum + getStaffShiftStats(u).cash, 0))}
              </span>
              <span className="text-[10px] text-slate-400">واجب استلامها من الطيارين والكاشير</span>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
              <span className="text-[11px] font-bold text-blue-700 block">مدفوعات إلكترونية مسجلة</span>
              <span className="text-lg sm:text-xl font-black text-blue-800 font-mono mt-1 block">
                {formatEGP(baseUsers.reduce((sum, u) => sum + getStaffShiftStats(u).electronic, 0))}
              </span>
              <span className="text-[10px] text-slate-400">عبر البطاقات وبوابات الدفع</span>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
              <span className="text-[11px] font-bold text-purple-700 block">تحويلات إنستاباي والمحافظ</span>
              <span className="text-lg sm:text-xl font-black text-purple-800 font-mono mt-1 block">
                {formatEGP(baseUsers.reduce((sum, u) => sum + getStaffShiftStats(u).instapay, 0))}
              </span>
              <span className="text-[10px] text-slate-400">مباشرة لحساب الفرع المسجل</span>
            </div>
          </div>

          {/* Active Staff Shift Cards */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-2xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-black text-slate-900">طاقم العمل والورديات اليومية الحالية</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  متابعة تحصيل كل كاشير ومحاسب ومندوب توصيل بالفرع، وتقفيل الوردية وحساب العجز أو الزيادة
                </p>
              </div>
              <span className="text-xs font-bold text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                {cairoToday()}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {baseUsers.map((user) => {
                const stats = getStaffShiftStats(user);
                const isCourier = user.role === 'courier';
                const cardName = sanitizeDisplayName(user.fullName, user.role, user.email);
                const dutyLabel = user.duty && dutyNames[user.duty] ? dutyNames[user.duty] : (isCourier ? 'كابتن توصيل (طيار)' : 'طاقم تشغيل');
                const existingClosedShift = shifts.find(s => s.userId === user.uid && s.status === 'closed' && s.shiftDate === cairoToday());
                const isClosed = Boolean(existingClosedShift);

                return (
                  <div
                    key={user.uid}
                    className={`rounded-2xl border p-4 flex flex-col justify-between transition-all ${
                      isClosed
                        ? 'bg-slate-50/80 border-slate-200 opacity-90'
                        : 'bg-white border-slate-200 hover:border-orange-300 hover:shadow-xs'
                    }`}
                  >
                    <div>
                      {/* Top Header */}
                      <div className="flex items-start justify-between gap-2.5 mb-3">
                        <div className="flex items-center gap-2.5">
                          {user.avatarUrl ? (
                            <img src={user.avatarUrl} alt={cardName} referrerPolicy="no-referrer" onError={(e) => { (e.currentTarget as HTMLElement).style.display = 'none'; }} className="w-10 h-10 rounded-full object-cover border border-slate-200 shadow-2xs shrink-0" />
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center font-bold text-sm border border-slate-200 shrink-0">
                              {cardName.charAt(0)}
                            </div>
                          )}
                          <div>
                            <h4 className="font-bold text-xs text-slate-900 leading-tight">{cardName}</h4>
                            <span className="text-[10px] text-slate-500 font-medium block mt-0.5">{dutyLabel}</span>
                          </div>
                        </div>

                        {isClosed ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-300">
                            <CheckCircle2 size={11} className="text-emerald-600" />
                            <span>مقفلة (Z-Report)</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            <span>وردية جارية</span>
                          </span>
                        )}
                      </div>

                      {/* Shift Breakdown Grid */}
                      <div className="bg-slate-50/70 rounded-xl p-2.5 border border-slate-100 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between text-slate-600">
                          <span className="text-[11px]">الطلبات المنجزة:</span>
                          <span className="font-bold font-mono text-slate-900">{stats.ordersCount} طلب</span>
                        </div>
                        <div className="flex items-center justify-between text-slate-600">
                          <span className="text-[11px]">إجمالي المبيعات:</span>
                          <span className="font-bold font-mono text-slate-900">{formatEGP(stats.gross)}</span>
                        </div>
                        <div className="flex items-center justify-between text-amber-900 pt-1 border-t border-slate-200/70">
                          <span className="text-[11px] font-bold flex items-center gap-1">
                            <Coins size={12} className="text-amber-600" />
                            <span>كاش مطلوب توريده:</span>
                          </span>
                          <span className="font-black font-mono text-amber-700">{formatEGP(stats.cash)}</span>
                        </div>
                        <div className="flex items-center justify-between text-slate-500 text-[10px]">
                          <span>إلكتروني: {formatEGP(stats.electronic)}</span>
                          <span>إنستاباي: {formatEGP(stats.instapay)}</span>
                        </div>
                      </div>

                      {isClosed && existingClosedShift && (
                        <div className="mt-2 p-2 bg-emerald-50/70 border border-emerald-100 rounded-xl text-[10px] text-emerald-950 space-y-0.5">
                          <div className="flex justify-between">
                            <span>المسلم فعلياً:</span>
                            <span className="font-bold font-mono">{formatEGP(existingClosedShift.actualCashHandover || 0)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>الفارق / العجز:</span>
                            <span className={`font-bold font-mono ${
                              (existingClosedShift.cashVariance || 0) < 0 ? 'text-rose-600' : (existingClosedShift.cashVariance || 0) > 0 ? 'text-blue-600' : 'text-emerald-600'
                            }`}>
                              {(existingClosedShift.cashVariance || 0) === 0 ? 'مطابق تماماً ✓' : `${existingClosedShift.cashVariance} ج.م`}
                            </span>
                          </div>
                          {existingClosedShift.carriedOverToNextDay && (
                            <span className="text-[9px] text-amber-800 font-bold block pt-0.5">تم ترحيل الرصيد لليوم التالي</span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Action Button */}
                    <div className="mt-3 pt-2.5 border-t border-slate-100">
                      {isClosed ? (
                        <button
                          type="button"
                          onClick={() => {
                            setReconcilingShift({ user, stats });
                            setReconcileActualCash(existingClosedShift?.actualCashHandover ?? stats.cash);
                            setReconcileNotes(existingClosedShift?.notes || '');
                            setReconcileCarryOver(Boolean(existingClosedShift?.carriedOverToNextDay));
                          }}
                          className="w-full py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Eye size={13} />
                          <span>عرض / تعديل تقرير التقفيل (Z-Report)</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setReconcilingShift({ user, stats });
                            setReconcileActualCash(stats.cash);
                            setReconcileNotes('');
                            setReconcileCarryOver(false);
                          }}
                          className="w-full py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-bold transition shadow-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                        >
                          <Clock size={13} />
                          <span>تقفيل الوردية اليومية (Z-Report)</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Shift History Log Table */}
          {shifts.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-2xs space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-800">سجل تقفيل الورديات اليومية المعتمدة</h3>
                <span className="text-[10px] text-slate-400 font-mono">{shifts.length} وردية مسجلة</span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-bold text-[11px]">
                      <th className="py-2.5 px-3">التاريخ</th>
                      <th className="py-2.5 px-3">اسم الموظف / المندوب</th>
                      <th className="py-2.5 px-3">المهمة</th>
                      <th className="py-2.5 px-3">الطلبات</th>
                      <th className="py-2.5 px-3">المبيعات</th>
                      <th className="py-2.5 px-3">الكاش المتوقع</th>
                      <th className="py-2.5 px-3">المسلم فعلياً</th>
                      <th className="py-2.5 px-3">الفارق (عجز/زيادة)</th>
                      <th className="py-2.5 px-3 text-center">الترحيل لليوم التالي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {shifts.map((s) => {
                      const variance = s.cashVariance || 0;
                      return (
                        <tr key={s.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">{s.shiftDate}</td>
                          <td className="py-2.5 px-3 font-bold text-slate-800">{s.userName}</td>
                          <td className="py-2.5 px-3 text-slate-500 text-[11px]">
                            {s.duty && dutyNames[s.duty] ? dutyNames[s.duty] : (s.userRole === 'courier' ? 'كابتن توصيل' : 'طاقم الفرع')}
                          </td>
                          <td className="py-2.5 px-3 font-mono">{s.ordersHandled} طلب</td>
                          <td className="py-2.5 px-3 font-mono font-bold">{formatEGP(s.expectedGross)}</td>
                          <td className="py-2.5 px-3 font-mono text-amber-800">{formatEGP(s.expectedCash)}</td>
                          <td className="py-2.5 px-3 font-mono font-bold text-emerald-800">{formatEGP(s.actualCashHandover || 0)}</td>
                          <td className="py-2.5 px-3">
                            <span className={`font-mono font-bold text-[11px] px-2 py-0.5 rounded ${
                              variance < 0 ? 'bg-rose-50 text-rose-700' : variance > 0 ? 'bg-blue-50 text-blue-700' : 'bg-emerald-50 text-emerald-700'
                            }`}>
                              {variance === 0 ? 'مطابق تماماً ✓' : `${variance > 0 ? '+' : ''}${variance} ج.م`}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {s.carriedOverToNextDay ? (
                              <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                                مرحل لليوم التالي ↻
                              </span>
                            ) : (
                              <span className="text-[10px] text-slate-400">لا يوجد ترحيل</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : (
      <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs font-body overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse text-sm">
            <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-500 text-xs font-bold font-heading">
              <tr>
                <th scope="col" className="px-4 py-3 font-bold">الاسم</th>
                {mode === 'merchant' ? (
                  <th scope="col" className="px-4 py-3 font-bold">المهمة</th>
                ) : tab === 'couriers' ? (
                  <>
                    <th scope="col" className="px-4 py-3 font-bold">الاعتماد</th>
                    <th scope="col" className="px-4 py-3 font-bold">الفحوصات</th>
                    <th scope="col" className="px-4 py-3 font-bold">المركبة</th>
                    <th scope="col" className="px-4 py-3 font-bold">يعمل لدى</th>
                  </>
                ) : tab === 'stores' ? (
                  <>
                    <th scope="col" className="px-4 py-3 font-bold">المتجر</th>
                    <th scope="col" className="px-4 py-3 font-bold">الدور</th>
                    <th scope="col" className="px-4 py-3 font-bold">آخر دخول</th>
                  </>
                ) : tab === 'customers' ? (
                  <>
                    <th scope="col" className="px-4 py-3 font-bold">الطلبات</th>
                    <th scope="col" className="px-4 py-3 font-bold">آخر طلب</th>
                    <th scope="col" className="px-4 py-3 font-bold">تاريخ التسجيل</th>
                  </>
                ) : (
                  <th scope="col" className="px-4 py-3 font-bold">آخر دخول</th>
                )}
                {!(mode !== 'merchant' && tab === 'couriers') && (
                  <th scope="col" className="px-4 py-3 font-bold">الحالة</th>
                )}
                <th scope="col" className="px-4 py-3 font-bold text-left"><span className="sr-only">الإجراءات</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleUsers.map((user) => {
                const store = stores.find((s) => s.id === user.storeId || matchStoreId(s.id, user.storeId));
                const cleanUserName = sanitizeDisplayName(user.fullName, user.role, user.email, store?.name);
                const approval = courierState(user);
                const stats = customerOrders.get(user.uid);
                const statusBadge = (
                  <Badge variant={user.disabled ? 'suspended' : 'active'} size="sm">
                    {user.disabled ? 'موقوف' : 'نشط'}
                  </Badge>
                );

                const isManagerInMerchantMode =
                  mode === 'merchant' &&
                  user.role === 'restaurant' &&
                  (!user.duty || user.duty === 'manager');
                const userStoreIdsList =
                  Array.isArray(user.storeIds) && user.storeIds.length > 0
                    ? user.storeIds
                    : (user.storeId ? [user.storeId] : []);
                const userStoreNamesList = userStoreIdsList
                  .map((sid) => stores.find((s) => s.id === sid || matchStoreId(s.id, sid))?.name)
                  .filter(Boolean) as string[];
                const extraBranchCount = Math.max(0, userStoreIdsList.length - 1);
                const menuItems: AccountRowMenuItem[] = [
                  { label: 'عرض الملف', icon: <Eye size={14} />, onSelect: () => setViewingUser(user) },
                  ...(!isManagerInMerchantMode
                    ? [{ label: 'إرسال بيانات الدخول', icon: <Send size={14} />, onSelect: () => openAccessDialog(user) }]
                    : []),
                  ...(user.role === 'courier' && approval === 'pending' && mode !== 'merchant'
                    ? [{ label: 'اعتماد المندوب', icon: <UserCheck size={14} />, onSelect: () => handleCourierApproval(user), disabled: busy }]
                    : []),
                  ...(!isManagerInMerchantMode
                    ? [{
                        label: user.disabled ? 'تفعيل الحساب' : 'إيقاف الحساب',
                        icon: <Power size={14} />,
                        onSelect: () => handleToggleStatus(user),
                        disabled: busy,
                      }]
                    : []),
                  ...(mode !== 'merchant'
                    ? [{ label: 'حذف الحساب', icon: <Trash2 size={14} />, tone: 'danger' as const, onSelect: () => setDeleteConfirmationUser(user), disabled: busy }]
                    : []),
                ];

                return (
                  <tr key={user.uid} className="hover:bg-slate-50/60 transition-colors">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3 min-w-[13rem]">
                        <UserTableAvatar key={user.avatarUrl || ''} avatarUrl={user.avatarUrl} name={cleanUserName} role={user.role} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => setViewingUser(user)}
                              className="font-bold text-slate-900 hover:text-teal-700 text-right truncate max-w-[14rem] block cursor-pointer"
                            >
                              {cleanUserName}
                            </button>
                            {user.role === 'admin' && user.duty && adminDutyNames[user.duty] && (
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-md border shrink-0 ${
                                  user.duty === 'call_center'
                                    ? 'bg-orange-50 text-orange-800 border-orange-200'
                                    : user.duty === 'accountant'
                                    ? 'bg-blue-50 text-blue-800 border-blue-200'
                                    : 'bg-slate-100 text-slate-700 border-slate-200'
                                }`}
                              >
                                {adminDutyNames[user.duty]}
                              </span>
                            )}
                          </div>
                          <span className="block text-xs text-slate-500 truncate max-w-[16rem]" dir="ltr" style={{ textAlign: 'right' }}>
                            {user.phone || user.email || 'لا توجد بيانات تواصل'}
                          </span>
                        </div>
                      </div>
                    </td>

                    {mode === 'merchant' ? (
                      <td className="px-4 py-3 text-slate-700 whitespace-nowrap">{staffDutyLabel(user)}</td>
                    ) : tab === 'couriers' ? (
                      <>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2 whitespace-nowrap">
                            <span className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-bold border ${
                              approval === 'active'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : approval === 'pending'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-rose-50 text-rose-700 border-rose-200'
                            }`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${approval === 'active' ? 'bg-emerald-500' : approval === 'pending' ? 'bg-amber-500' : 'bg-rose-500'}`} />
                              {approval === 'active' ? 'معتمد' : approval === 'pending' ? 'بانتظار الاعتماد' : 'موقوف'}
                            </span>
                            {approval === 'pending' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleCourierApproval(user)}
                                className="h-7 px-2.5 rounded-md text-xs font-bold text-teal-700 hover:bg-teal-50 border border-teal-200 cursor-pointer disabled:opacity-50"
                              >
                                اعتماد
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-col gap-1 text-xs whitespace-nowrap">
                            {([['الفحص الطبي', user.drugTestStatus], ['الفيش الجنائي', user.criminalRecordStatus]] as const).map(([label, value]) => (
                              <span key={label} className="inline-flex items-center gap-1.5 text-slate-600">
                                <span className={`w-1.5 h-1.5 rounded-full ${value === 'passed' ? 'bg-emerald-500' : value === 'failed' ? 'bg-rose-500' : 'bg-slate-300'}`} />
                                <span>{label}:</span>
                                <span className={`font-bold ${value === 'passed' ? 'text-emerald-700' : value === 'failed' ? 'text-rose-700' : 'text-slate-500'}`}>
                                  {value === 'passed' ? 'سليم' : value === 'failed' ? 'مرفوض' : 'لم يكتمل'}
                                </span>
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5 text-slate-700">
                            {user.vehicleType === 'bicycle' ? <Bike size={14} className="text-slate-400" /> : <Car size={14} className="text-slate-400" />}
                            <span>{user.vehicleType === 'bicycle' ? 'دراجة' : user.vehicleType === 'car' ? 'سيارة' : 'موتسيكل'}</span>
                          </div>
                          {user.vehiclePlate && <span className="text-xs text-slate-500">{user.vehiclePlate}</span>}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {store ? (
                            <span className="inline-flex items-center gap-1.5 text-slate-800 font-semibold">
                              <StoreIcon size={14} className="text-slate-400" />
                              {store.name}
                            </span>
                          ) : (
                            <span className="text-slate-500">الأسطول العام</span>
                          )}
                        </td>
                      </>
                    ) : tab === 'stores' ? (
                      <>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {store ? (
                            <div className="inline-flex items-center gap-1.5" title={userStoreNamesList.join(' • ')}>
                              <span className="font-semibold text-slate-800">{store.name}</span>
                              {extraBranchCount > 0 && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-violet-50 text-violet-800 border border-violet-200">
                                  +{extraBranchCount} {extraBranchCount === 1 ? 'فرع' : 'فروع'}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-amber-700 text-xs font-bold">غير مرتبط بمتجر</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-700 whitespace-nowrap">{staffDutyLabel(user)}</td>
                        <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{formatDay(user.lastSignInAt) || 'لم يدخل بعد'}</td>
                      </>
                    ) : tab === 'customers' ? (
                      <>
                        <td className="px-4 py-3 tabular-nums font-bold text-slate-800">{stats?.count || 0}</td>
                        <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{stats?.last ? formatDay(stats.last) : 'لا توجد طلبات'}</td>
                        <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{formatDay(user.createdAt) || '—'}</td>
                      </>
                    ) : (
                      <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{formatDay(user.lastSignInAt) || 'لم يدخل بعد'}</td>
                    )}

                    {!(mode !== 'merchant' && tab === 'couriers') && (
                      <td className="px-4 py-3">{statusBadge}</td>
                    )}

                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        {!isManagerInMerchantMode && (
                          <button
                            type="button"
                            onClick={() => openEditForm(user)}
                            className="h-8 px-3 rounded-lg border border-slate-200 bg-white hover:border-teal-600 hover:text-teal-700 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                          >
                            <Edit3 size={13} />
                            <span>تعديل</span>
                          </button>
                        )}
                        <AccountRowMenu items={menuItems} label={`إجراءات أخرى لحساب ${cleanUserName}`} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {!loading && !visibleUsers.length && (
          <div className="px-6 py-12 text-center space-y-3">
            <Users size={28} className="mx-auto text-slate-300" />
            <p className="font-bold text-sm text-slate-700">{mode === 'merchant' ? 'لا يوجد أعضاء فريق مطابقون' : activeTab.empty}</p>
            {query || statusFilter || storeFilter ? (
              <button
                type="button"
                onClick={() => { setQuery(''); setStatusFilter(''); setStoreFilter(''); }}
                className="text-sm font-bold text-teal-700 hover:underline cursor-pointer"
              >
                مسح البحث والتصفية
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openCreateForm(mode === 'merchant' ? undefined : activeTab.role)}
                className="text-sm font-bold text-teal-700 hover:underline cursor-pointer"
              >
                {addLabel}
              </button>
            )}
          </div>
        )}
        {loading && !visibleUsers.length && (
          <div className="px-6 py-12 text-center text-sm text-slate-500">جارٍ تحميل الحسابات...</div>
        )}
      </div>
      )}

      {/* 4.5 POP-UP MODAL: Daily Work Shift Closure (Z-Report) */}
      {reconcilingShift && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto" dir="rtl">
          <div className="bg-white rounded-2xl max-w-lg w-full border border-slate-200 shadow-2xl flex flex-col animate-fadeIn">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/80 rounded-t-2xl">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-orange-100 text-orange-700 flex items-center justify-center">
                  <Clock size={16} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">تقفيل الوردية اليومية (Z-Report)</h3>
                  <p className="text-[10px] text-slate-500">حساب النقدية، تسجيل العجز أو الزيادة، وترحيل الرصيد</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReconcilingShift(null)}
                className="w-7 h-7 rounded-full bg-slate-200 hover:bg-slate-300 flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>

            <form onSubmit={handleCloseShift} className="p-4 sm:p-5 space-y-4 text-xs">
              {/* Staff Details Header */}
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 flex items-center justify-between">
                <div>
                  <span className="font-bold text-slate-800 text-xs block">{reconcilingShift.user.fullName}</span>
                  <span className="text-[10px] text-slate-500">
                    {reconcilingShift.user.duty && dutyNames[reconcilingShift.user.duty] ? dutyNames[reconcilingShift.user.duty] : (reconcilingShift.user.role === 'courier' ? 'كابتن توصيل' : 'طاقم الفرع')}
                  </span>
                </div>
                <span className="text-[11px] font-mono font-bold bg-white px-2.5 py-1 rounded-lg border border-slate-200 text-slate-700">
                  {cairoToday()}
                </span>
              </div>

              {/* System Calculated Metrics */}
              <div className="grid grid-cols-2 gap-2.5 bg-slate-50/50 p-3 rounded-xl border border-slate-100">
                <div>
                  <span className="text-[10px] text-slate-500 block">إجمالي المبيعات بالوردية:</span>
                  <span className="text-sm font-black text-slate-800 font-mono">{formatEGP(reconcilingShift.stats.gross)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">عدد الطلبات المنفذة:</span>
                  <span className="text-sm font-black text-slate-800 font-mono">{reconcilingShift.stats.ordersCount} طلب</span>
                </div>
                <div className="col-span-2 pt-2 border-t border-slate-200/80 flex items-center justify-between">
                  <span className="text-xs font-bold text-amber-800">الكاش المسجل بالمنظومة (المطلوب توريده):</span>
                  <span className="text-base font-black text-amber-700 font-mono">{formatEGP(reconcilingShift.stats.cash)}</span>
                </div>
              </div>

              {/* Actual Cash Input */}
              <div className="space-y-1">
                <label className="block font-bold text-slate-800 text-xs">
                  المبلغ الفعلي المسلم نقداً للخزينة (ج.م) *
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  required
                  value={reconcileActualCash}
                  onChange={(e) => setReconcileActualCash(e.target.value)}
                  placeholder="أدخل المبلغ المسلم فعلياً بالجنيه المصري..."
                  className="w-full h-10 px-3 border border-slate-300 rounded-xl text-sm font-black font-mono focus:outline-none focus:border-orange-500 bg-white"
                />
              </div>

              {/* Live Variance Calculation */}
              {reconcileActualCash !== '' && (
                <div className={`p-3 rounded-xl border flex items-center justify-between ${
                  Number(reconcileActualCash) - reconcilingShift.stats.cash === 0
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : Number(reconcileActualCash) - reconcilingShift.stats.cash < 0
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : 'bg-blue-50 border-blue-200 text-blue-800'
                }`}>
                  <div>
                    <span className="font-bold text-xs block">
                      {Number(reconcileActualCash) - reconcilingShift.stats.cash === 0
                        ? 'المبلغ مطابق تماماً للعهدة المسجلة ✓'
                        : Number(reconcileActualCash) - reconcilingShift.stats.cash < 0
                        ? 'يوجد عجز نقدي في التوريد ⚠️'
                        : 'توجد زيادة نقدية في التوريد ℹ️'}
                    </span>
                    <span className="text-[10px] opacity-80">
                      الفارق = المسلم فعلياً - المطلوب توريده
                    </span>
                  </div>
                  <span className="text-sm font-black font-mono">
                    {Number(reconcileActualCash) - reconcilingShift.stats.cash === 0
                      ? '0 ج.م'
                      : `${Number(reconcileActualCash) - reconcilingShift.stats.cash > 0 ? '+' : ''}${Number(reconcileActualCash) - reconcilingShift.stats.cash} ج.م`}
                  </span>
                </div>
              )}

              {/* Carry Over Checkbox */}
              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={reconcileCarryOver}
                  onChange={(e) => setReconcileCarryOver(e.target.checked)}
                  className="mt-0.5 rounded text-orange-600 focus:ring-orange-500"
                />
                <div>
                  <span className="font-bold text-xs text-slate-800 block">ترحيل الرصيد / العجز لوردية اليوم التالي</span>
                  <span className="text-[10px] text-slate-500 leading-relaxed block mt-0.5">
                    يتم تسجيل الفارق كعهدة متبقية على حساب الموظف أو ترحيل النقدية بالدرج لبدء الوردية القادمة بها.
                  </span>
                </div>
              </label>

              {/* Notes */}
              <div className="space-y-1">
                <label className="block font-bold text-slate-700 text-xs">
                  ملاحظات التقفيل اليومي (اختياري)
                </label>
                <textarea
                  value={reconcileNotes}
                  onChange={(e) => setReconcileNotes(e.target.value)}
                  placeholder="أسباب العجز أو الزيادة، أو فواتير تم تأجيل تسليمها..."
                  rows={2}
                  className="w-full p-2.5 border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-orange-500 resize-none bg-white"
                />
              </div>

              {/* Actions */}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setReconcilingShift(null)}
                  className="px-4 py-2 border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold rounded-xl cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={reconcileBusy}
                  className="px-5 py-2 bg-orange-600 hover:bg-orange-700 text-white font-bold rounded-xl shadow-xs transition active:scale-95 cursor-pointer disabled:opacity-50"
                >
                  {reconcileBusy ? 'جارٍ الحفظ…' : 'اعتماد وإغلاق الوردية اليومية'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 5. POP-UP MODAL: Structured Multi-Section Form (Image 4 & User Request) */}
      {isFormModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-3xl w-full border border-slate-200 shadow-2xl flex flex-col max-h-[92vh] animate-fadeIn">
            {/* Modal Header */}
            <div className="py-2.5 px-4 border-b border-slate-100 flex items-center justify-between shrink-0 bg-slate-50/60 rounded-t-2xl">
              <div>
                <h2 className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <FileCheck size={15} className="text-teal-700" />
                  <span>
                    {editingUser
                      ? `تعديل بيانات المستخدم: ${editingUser.fullName || editingUser.email}`
                      : formRole === 'courier' ? 'إضافة مندوب جديد' : formRole === 'restaurant' ? 'إضافة حساب متجر' : formRole === 'admin' ? 'إضافة عضو إدارة / كول سنتر' : 'إضافة عميل جديد'}
                  </span>
                </h2>
                <p className="text-[10px] text-slate-500 mt-0.5">
                  أدخل بيانات الحساب والتحقق المطلوب لإضافته للمنظومة.
                </p>
              </div>
              <button
                type="button"
                onClick={closeFormModal}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-200/60 transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Body (Scrollable) */}
            <div className="p-3.5 sm:p-4 overflow-y-auto space-y-3 text-[11px]">
              {error && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg flex items-center gap-2 font-bold text-[11px]">
                  <AlertCircle size={14} />
                  <span>{error}</span>
                </div>
              )}

              <form
                id="user-mgmt-form"
                onInput={(event) => {
                  const field = event.target as HTMLInputElement;
                  field.setCustomValidity?.('');
                  if (field.name) {
                    setFieldErrors((prev) => {
                      const next = { ...prev };
                      delete next[field.name];
                      return next;
                    });
                  }
                }}
                onSubmit={handleSubmit}
                className="space-y-3"
              >
                {/* 1. Account Role Classification Selector (Distinct interactive options) */}
                <div className="bg-slate-50/90 border border-slate-200 rounded-xl p-2.5 sm:p-3 space-y-2">
                  <div className="flex items-center justify-between border-b border-slate-200/70 pb-1.5">
                    <label className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
                      <UserCheck size={14} className="text-teal-700" />
                      <span>1. تحديد نوع وتصنيف الحساب *</span>
                    </label>
                    <span className="text-[10px] text-slate-500 font-medium">
                      تتغير الحقول المعروضة تلقائياً بحسب النوع المختار
                    </span>
                  </div>

                  {/* Interactive Role Cards (Tailored for Merchant Team or Global Admin) */}
                  {mode === 'merchant' ? (
                    <div className={`grid grid-cols-2 ${canAssignManager ? 'lg:grid-cols-5' : 'lg:grid-cols-4'} gap-2.5`}>
                      {canAssignManager && (
                        <button
                          type="button"
                          onClick={() => { setFormRole('restaurant'); setFormDuty('manager'); }}
                          className={`h-11 px-2.5 rounded-lg border text-right transition-all cursor-pointer flex items-center gap-2 ${
                            formRole === 'restaurant' && formDuty === 'manager'
                              ? 'border-teal-700 bg-teal-50/90 text-teal-950 ring-2 ring-teal-700/20 shadow-xs'
                              : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <div className="flex items-center shrink-0">
                            <span className="w-7 h-7 rounded-md bg-teal-100 text-teal-700 flex items-center justify-center">
                              <ShieldCheck size={16} />
                            </span>
                          </div>
                          <div className="min-w-0">
                            <p className="font-bold text-xs text-slate-900 truncate">مدير المتجر</p>
                            <p className="sr-only">صلاحية كاملة على المتجر والطاقم</p>
                          </div>
                        </button>
                      )}

                      {/* Merchant Role 1: Courier */}
                      <button
                        type="button"
                        onClick={() => { setFormRole('courier'); setFormDuty('courier' as any); }}
                        className={`h-11 px-2.5 rounded-lg border text-right transition-all cursor-pointer flex items-center gap-2 ${
                          formRole === 'courier'
                            ? 'border-amber-600 bg-amber-50/90 text-amber-950 ring-2 ring-amber-600/20 shadow-xs'
                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="flex items-center shrink-0">
                          <span className="w-7 h-7 rounded-md bg-amber-100 text-amber-700 flex items-center justify-center">
                            <Bike size={16} />
                          </span>
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-xs text-slate-900 truncate">كابتن توصيل (طيار)</p>
                          <p className="sr-only">أسطول الفرع وتوصيل الطلبات</p>
                        </div>
                      </button>

                      {/* Merchant Role 2: Cashier */}
                      <button
                        type="button"
                        onClick={() => { setFormRole('restaurant'); setFormDuty('cashier'); }}
                        className={`h-11 px-2.5 rounded-lg border text-right transition-all cursor-pointer flex items-center gap-2 ${
                          formRole === 'restaurant' && formDuty === 'cashier'
                            ? 'border-emerald-600 bg-emerald-50/90 text-emerald-950 ring-2 ring-emerald-600/20 shadow-xs'
                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="flex items-center shrink-0">
                          <span className="w-7 h-7 rounded-md bg-emerald-100 text-emerald-700 flex items-center justify-center">
                            <Wallet size={16} />
                          </span>
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-xs text-slate-900 truncate">كاشير ونقاط البيع</p>
                          <p className="sr-only">تحصيل الكاش وإدارة المبيعات</p>
                        </div>
                      </button>

                      {/* Merchant Role 3: Accountant */}
                      <button
                        type="button"
                        onClick={() => { setFormRole('restaurant'); setFormDuty('accountant'); }}
                        className={`h-11 px-2.5 rounded-lg border text-right transition-all cursor-pointer flex items-center gap-2 ${
                          formRole === 'restaurant' && formDuty === 'accountant'
                            ? 'border-blue-600 bg-blue-50/90 text-blue-950 ring-2 ring-blue-600/20 shadow-xs'
                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="flex items-center shrink-0">
                          <span className="w-7 h-7 rounded-md bg-blue-100 text-blue-700 flex items-center justify-center">
                            <DollarSign size={16} />
                          </span>
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-xs text-slate-900 truncate">محاسب الفرع</p>
                          <p className="sr-only">تقفيل الورديات والتقارير</p>
                        </div>
                      </button>

                      {/* Merchant Role 4: Chef / Kitchen */}
                      <button
                        type="button"
                        onClick={() => { setFormRole('restaurant'); setFormDuty('preparer'); }}
                        className={`h-11 px-2.5 rounded-lg border text-right transition-all cursor-pointer flex items-center gap-2 ${
                          formRole === 'restaurant' && formDuty === 'preparer'
                            ? 'border-orange-600 bg-orange-50/90 text-orange-950 ring-2 ring-orange-600/20 shadow-xs'
                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="flex items-center shrink-0">
                          <span className="w-7 h-7 rounded-md bg-orange-100 text-orange-700 flex items-center justify-center">
                            <StoreIcon size={16} />
                          </span>
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-xs text-slate-900 truncate">مسؤول تجهيز وتحضير</p>
                          <p className="sr-only">استقبال وتجهيز الطلبات</p>
                        </div>
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                      {/* Role 1: Employee */}
                      <button
                        type="button"
                        onClick={() => setFormRole('employee')}
                        className={`h-11 px-2.5 rounded-lg border text-right transition-all cursor-pointer flex items-center gap-2 ${
                          formRole === 'employee'
                            ? 'border-purple-600 bg-purple-50/90 text-purple-950 ring-2 ring-purple-600/20 shadow-xs'
                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="flex items-center shrink-0">
                          <span className="w-7 h-7 rounded-md bg-purple-100 text-purple-700 flex items-center justify-center">
                            <Building2 size={16} />
                          </span>
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-xs text-slate-900 truncate">عميل / مستخدم</p>
                          <p className="sr-only">أفراد، منازل، مقرات عمل، وشركات</p>
                        </div>
                      </button>

                      {/* Role 2: Restaurant / Merchant */}
                      <button
                        type="button"
                        onClick={() => {
                          setFormRole('restaurant');
                          setFormDuty((prev) => ['manager', 'cashier', 'accountant', 'preparer'].includes(prev) ? prev : 'manager');
                          const targetId = selectedStoreId || fixedStoreId || stores[0]?.id || '';
                          if (targetId) handleStoreChange(targetId);
                        }}
                        className={`h-11 px-2.5 rounded-lg border text-right transition-all cursor-pointer flex items-center gap-2 ${
                          formRole === 'restaurant'
                            ? 'border-emerald-600 bg-emerald-50/90 text-emerald-950 ring-2 ring-emerald-600/20 shadow-xs'
                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="flex items-center shrink-0">
                          <span className="w-7 h-7 rounded-md bg-emerald-100 text-emerald-700 flex items-center justify-center">
                            <StoreIcon size={16} />
                          </span>
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-xs text-slate-900 truncate">تاجر / شريك</p>
                          <p className="sr-only">إدارة المتجر والطلبات</p>
                        </div>
                      </button>

                      {/* Role 3: Courier */}
                      <button
                        type="button"
                        onClick={() => {
                          if (formRole !== 'courier') {
                            setSelectedStoreId(fixedStoreId || (editingUser?.role === 'courier' ? editingUser.storeId || '' : ''));
                          }
                          setFormRole('courier');
                        }}
                        className={`h-11 px-2.5 rounded-lg border text-right transition-all cursor-pointer flex items-center gap-2 ${
                          formRole === 'courier'
                            ? 'border-amber-600 bg-amber-50/90 text-amber-950 ring-2 ring-amber-600/20 shadow-xs'
                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="flex items-center shrink-0">
                          <span className="w-7 h-7 rounded-md bg-amber-100 text-amber-700 flex items-center justify-center">
                            <Bike size={16} />
                          </span>
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-xs text-slate-900 truncate">كابتن توصيل</p>
                          <p className="sr-only">مندوب توصيل معتمد بالمنظومة</p>
                        </div>
                      </button>

                      {/* Role 4: Admin */}
                      <button
                        type="button"
                        onClick={() => setFormRole('admin')}
                        className={`h-11 px-2.5 rounded-lg border text-right transition-all cursor-pointer flex items-center gap-2 ${
                          formRole === 'admin'
                            ? 'border-slate-800 bg-slate-100 text-slate-950 ring-2 ring-slate-800/20 shadow-xs'
                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="flex items-center shrink-0">
                          <span className="w-7 h-7 rounded-md bg-slate-200 text-slate-800 flex items-center justify-center">
                            <ShieldCheck size={16} />
                          </span>
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-xs text-slate-900 truncate">مدير المنظومة</p>
                          <p className="sr-only">صلاحيات إدارية ومالية كاملة</p>
                        </div>
                      </button>
                    </div>
                  )}

                  {/* Hidden form input to submit role */}
                  <input type="hidden" name="role" value={formRole} />
                </div>

                {/* 2. Personal Avatar Upload (Now or Later) & Basic Credentials */}
                <div className="bg-slate-50/80 border border-slate-200 rounded-xl p-3 space-y-3">
                  <h3 className="text-xs font-bold text-slate-800 flex items-center gap-1.5 border-b border-slate-200/60 pb-2">
                    <User size={15} className="text-teal-700" />
                    <span>2. الصورة الشخصية والبيانات الأساسية</span>
                  </h3>

                  {/* Avatar Upload Card */}
                  <div className="flex items-center gap-3">
                    {/* Avatar Preview */}
                    <div className="relative shrink-0">
                      {formAvatarUrl ? (
                        <img
                          src={formAvatarUrl}
                          alt="الصورة الشخصية"
                          className="w-12 h-12 rounded-full object-cover border-2 border-teal-600 shadow-2xs"
                        />
                      ) : (
                        <div className="w-12 h-12 rounded-full bg-slate-100 border border-dashed border-slate-300 flex flex-col items-center justify-center text-slate-400">
                          <User size={20} />
                          <span className="text-[8px] font-bold">بدون صورة</span>
                        </div>
                      )}
                      <input
                        ref={avatarInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleAvatarUpload}
                        className="hidden"
                      />
                    </div>

                    {/* Avatar Upload Actions & Info */}
                    <div className="flex-1 min-w-0 text-right space-y-0.5">
                      <div className="flex items-center justify-start gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => avatarInputRef.current?.click()}
                          className="px-2.5 py-1 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 rounded-lg font-bold text-[10px] flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <Camera size={12} className="text-teal-700" />
                          <span>{formAvatarUrl ? 'تغيير الصورة' : 'رفع صورة شخصية (اختياري)'}</span>
                        </button>
                        {formAvatarUrl && (
                          <button
                            type="button"
                            onClick={() => { setFormAvatarUrl(''); setFormAvatarFile(null); }}
                            className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg font-bold text-[10px] flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <Trash2 size={11} />
                            <span>إزالة</span>
                          </button>
                        )}
                      </div>
                      <p className="text-[10px] text-slate-400 leading-normal">
                        اختيارية، حتى 2 ميجابايت (JPG أو PNG أو WebP).
                      </p>
                    </div>
                  </div>

                  {/* Basic Input Fields */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-2.5">
                    <div>
                      <label className="block text-slate-600 font-bold mb-0.5 text-[10px]">الاسم بالكامل *</label>
                      <input
                        name="fullName"
                        required
                        maxLength={120}
                        value={formFullName}
                        onChange={(e) => setFormFullName(e.target.value)}
                        placeholder="مثال: أحمد محمود علي"
                        className="w-full h-8 px-2.5 border border-slate-300 rounded-lg text-[11px] focus:outline-none focus:border-teal-600 bg-white"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-600 font-bold mb-0.5 text-[10px]">البريد الإلكتروني المعتمد *</label>
                      <input
                        name="email"
                        type="email"
                        required
                        maxLength={160}
                        dir="ltr"
                        defaultValue={editingUser?.email}
                        placeholder="user@sangoub.com"
                        className="w-full h-8 px-2.5 border border-slate-300 rounded-lg text-[11px] text-right focus:outline-none focus:border-teal-600 bg-white"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-600 font-bold mb-0.5 text-[10px]">رقم الهاتف (واتساب) *</label>
                      <input
                        name="phone"
                        inputMode="tel"
                        required
                        maxLength={30}
                        dir="ltr"
                        defaultValue={editingUser?.phone}
                        placeholder="01012345678"
                        className="w-full h-8 px-2.5 border border-slate-300 rounded-lg text-[11px] text-right focus:outline-none focus:border-teal-600 bg-white"
                      />
                    </div>
                  </div>

                  {/* Password Assignment / Reset */}
                  <div className="mt-2 pt-2 border-t border-slate-200/70">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="text-slate-700 font-bold text-[10px] flex items-center gap-1">
                        <Lock size={11} className="text-amber-600" />
                        <span>{editingUser ? 'تعيين كلمة مرور جديدة (اختياري)' : 'كلمة المرور للدخول المباشر (اختياري)'}</span>
                      </label>
                      <button
                        type="button"
                        onClick={generateFormPassword}
                        className="px-2 py-0.5 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded text-[10px] font-bold text-amber-900 flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <Sparkles size={10} className="text-amber-600" />
                        <span>توليد كلمة مرور قوية</span>
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        name="password"
                        type={showFormPassword ? 'text' : 'password'}
                        value={formPassword}
                        onChange={(e) => setFormPassword(e.target.value)}
                        minLength={6}
                        maxLength={128}
                        dir={formPassword ? 'ltr' : 'rtl'}
                        autoComplete="new-password"
                        placeholder={editingUser ? 'اتركه فارغًا للإبقاء على كلمة المرور الحالية' : 'أدخل كلمة مرور (6 خانات فأكثر) أو اتركه فارغًا'}
                        className={`w-full h-8 pl-8 pr-2.5 border border-slate-300 rounded-lg text-[11px] text-right focus:outline-none ${formPassword ? 'font-mono' : ''} focus:border-teal-600 bg-white`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowFormPassword((v) => !v)}
                        className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                        title={showFormPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                      >
                        {showFormPassword ? <EyeOff size={13} /> : <Eye size={13} />}
                      </button>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-1">
                      {editingUser
                        ? 'كلمات المرور السابقة مشفرة؛ عند كتابة كلمة مرور جديدة وحفظ التعديل ستظهر لك لنسخها أو إرسالها عبر واتساب.'
                        : 'عند إدخال أو توليد كلمة مرور يتم تفعيل الدخول الفوري بها وعرضها في بطاقة الإرسال للواتساب.'}
                    </p>
                  </div>
                </div>

                {/* 3. ROLE-SPECIFIC SECTIONS: Strictly isolated per selected role */}

                {/* Role Specific: Government Employee */}
                {formRole === 'employee' && (
                  <div className="bg-purple-50/50 border border-purple-200/80 rounded-xl p-2.5 sm:p-3 space-y-2">
                    <div className="flex items-center justify-between border-b border-purple-200/60 pb-1.5">
                      <h3 className="text-[11px] font-bold text-purple-950 flex items-center gap-1.5">
                        <Building2 size={13} className="text-purple-700" />
                        <span>3. عنوان التوصيل وبيانات المقر السكني أو العمل</span>
                      </h3>
                      <span className="text-[9px] bg-purple-200/80 text-purple-900 px-1.5 py-0.5 rounded font-bold">
                        بيانات التوصيل والتسليم
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-2.5">
                      <div>
                        <label className="block text-slate-600 font-bold mb-0.5 text-[10px]">المنطقة / الحي أو جهة التوصيل</label>
                        <input
                          name="ministry"
                          maxLength={120}
                          defaultValue={editingUser?.ministry}
                          placeholder="مثال: الحي السكني، المعادي"
                          className="w-full h-8 px-2.5 border border-slate-300 rounded-lg text-[11px] bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 font-bold mb-0.5 text-[10px]">رقم العقار / المبنى / الدور</label>
                        <input
                          name="floorNumber"
                          maxLength={60}
                          defaultValue={editingUser?.floorNumber}
                          placeholder="مثال: عمارة 14 - الدور 3"
                          className="w-full h-8 px-2.5 border border-slate-300 rounded-lg text-[11px] bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 font-bold mb-0.5 text-[10px]">رقم الشقة / المكتب / الوحدة</label>
                        <input
                          name="roomNumber"
                          maxLength={80}
                          defaultValue={editingUser?.roomNumber}
                          placeholder="مثال: شقة 12 أو مكتب 402"
                          className="w-full h-8 px-2.5 border border-slate-300 rounded-lg text-[11px] bg-white"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Role Specific: Restaurant / Merchant */}
                {formRole === 'restaurant' && (() => {
                  const effectiveIds = fixedStoreId
                    ? [fixedStoreId]
                    : (selectedStoreIds.length > 0 ? selectedStoreIds : (selectedStoreId ? [selectedStoreId] : []));
                  const primaryStoreId = effectiveIds[0] || '';
                  const activeMerchantStore = stores.find((s) => s.id === primaryStoreId || matchStoreId(s.id, primaryStoreId) || String(s.id).toLowerCase() === String(primaryStoreId).toLowerCase());
                  const storeAddress = formAddress || activeMerchantStore?.preciseAddress || activeMerchantStore?.locationInDistrict || (activeMerchantStore as any)?.address || 'العنوان مسجل ومربوط بالمتجر';
                  const isMultiBranch = effectiveIds.length > 1;

                  return (
                    <div className="bg-emerald-50/50 border border-emerald-200/80 rounded-xl p-2.5 sm:p-3 space-y-2.5">
                      <div className="flex items-center justify-between border-b border-emerald-200/60 pb-1.5">
                        <h3 className="text-[11px] font-bold text-emerald-950 flex items-center gap-1.5">
                          <StoreIcon size={13} className="text-emerald-700" />
                          <span>3. بيانات المتاجر والفروع والصلاحيات التشغيلية</span>
                        </h3>
                        <span className="text-[9px] bg-emerald-200/80 text-emerald-900 px-1.5 py-0.5 rounded font-bold">
                          {isMultiBranch ? `مدير فروع (${effectiveIds.length} متاجر)` : 'فرع واحد'}
                        </span>
                      </div>

                      {/* Store Selector (Multi-select in Admin mode, fixed in Merchant mode) */}
                      {mode !== 'merchant' && !fixedStoreId ? (
                        <div className="relative space-y-2">
                          <label className="block text-emerald-950 font-bold flex items-center justify-between text-[10px]">
                            <span className="flex items-center gap-1">
                              <StoreIcon size={12} className="text-emerald-700" />
                              <span>اختيار المتجر أو الفروع التابعة للحساب *</span>
                            </span>
                            <span className="text-[9px] text-emerald-800 bg-emerald-100/80 px-1.5 py-0.5 rounded font-bold">
                              يمكنك اختيار متجر واحد أو عدة فروع
                            </span>
                          </label>

                          {/* Hidden form input for submission */}
                          <input type="hidden" name="storeId" value={primaryStoreId} />

                          {/* Selected Branch Chips */}
                          {effectiveIds.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {effectiveIds.map((sid, idx) => {
                                const st = stores.find((s) => s.id === sid || matchStoreId(s.id, sid));
                                return (
                                  <span
                                    key={sid}
                                    className="inline-flex items-center gap-1.5 bg-white border border-emerald-300 text-emerald-950 rounded-lg px-2 py-1 text-[10px] font-bold shadow-2xs"
                                  >
                                    <StoreIcon size={11} className="text-emerald-600 shrink-0" />
                                    <span>{st?.name || sid.slice(0, 8)}</span>
                                    {idx === 0 && isMultiBranch && (
                                      <span className="text-[8px] bg-emerald-100 text-emerald-800 px-1 rounded">رئيسي</span>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleToggleStoreSelection(sid)}
                                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                                      aria-label={`إزالة ${st?.name || 'الفرع'}`}
                                    >
                                      <X size={11} />
                                    </button>
                                  </span>
                                );
                              })}
                            </div>
                          )}

                          {/* Custom Multi-Select Dropdown Trigger */}
                          <button
                            type="button"
                            onClick={() => setIsStoreSelectOpen((prev) => !prev)}
                            className="w-full min-h-[38px] px-3 py-1.5 border border-emerald-500 hover:border-emerald-600 focus:border-emerald-700 rounded-lg text-[11px] bg-white font-bold text-slate-800 shadow-2xs flex items-center justify-between gap-2 text-right transition-all cursor-pointer ring-1 ring-emerald-500/10"
                          >
                            <div className="flex items-center gap-2 overflow-hidden">
                              {activeMerchantStore?.logoUrl || activeMerchantStore?.logo ? (
                                <img
                                  src={activeMerchantStore.logoUrl || activeMerchantStore.logo}
                                  alt=""
                                  className="w-6 h-6 rounded-md object-cover border border-slate-200 shrink-0"
                                />
                              ) : (
                                <span className="w-6 h-6 rounded-md bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold shrink-0">
                                  <StoreIcon size={12} />
                                </span>
                              )}
                              <div className="truncate text-right">
                                <p className="text-[11px] font-bold text-slate-900 truncate">
                                  {effectiveIds.length === 0
                                    ? '-- اضغط لاختيار متجر أو أكثر --'
                                    : effectiveIds.length === 1
                                    ? (activeMerchantStore?.name || 'فرع محدد')
                                    : `${activeMerchantStore?.name || 'فرع'} + ${effectiveIds.length - 1} ${effectiveIds.length - 1 === 1 ? 'فرع آخر' : 'فروع أخرى'}`}
                                </p>
                                <p className="text-[9px] text-slate-500 truncate font-normal">
                                  {isMultiBranch
                                    ? 'سيظهر للحساب قائمة تبديل سريعة بين هذه الفروع فقط'
                                    : (activeMerchantStore?.locationInDistrict || activeMerchantStore?.preciseAddress || activeMerchantStore?.type || 'انقر لإضافة فروع أخرى لنفس الحساب')}
                                </p>
                              </div>
                            </div>
                            <ChevronDown
                              size={15}
                              className={`text-emerald-700 transition-transform duration-200 shrink-0 ${
                                isStoreSelectOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          {/* Dropdown Menu Options (Checkboxes for Multi-Store) */}
                          {isStoreSelectOpen && (
                            <>
                              <div
                                className="fixed inset-0 z-40"
                                onClick={() => setIsStoreSelectOpen(false)}
                              />

                              <div className="absolute top-full right-0 left-0 mt-1 z-50 bg-white border border-emerald-400 rounded-xl shadow-xl overflow-hidden max-h-72 flex flex-col animate-fadeIn">
                                <div className="p-1.5 border-b border-slate-100 bg-slate-50/80 flex items-center gap-1.5">
                                  <input
                                    type="text"
                                    value={storeFilterText}
                                    onChange={(e) => setStoreFilterText(e.target.value)}
                                    placeholder="بحث سريع باسم المتجر أو العنوان..."
                                    className="flex-1 h-7 px-2 border border-slate-200 rounded-md text-[11px] bg-white focus:outline-none focus:border-emerald-600"
                                    onClick={(e) => e.stopPropagation()}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setIsStoreSelectOpen(false);
                                      setStoreFilterText('');
                                    }}
                                    className="h-7 px-3 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer shrink-0"
                                  >
                                    تم ({effectiveIds.length})
                                  </button>
                                </div>

                                <div className="overflow-y-auto divide-y divide-slate-100 p-1">
                                  {stores
                                    .filter((s) => {
                                      if (!storeFilterText.trim()) return true;
                                      const q = storeFilterText.toLowerCase();
                                      return (
                                        s.name?.toLowerCase().includes(q) ||
                                        s.locationInDistrict?.toLowerCase().includes(q) ||
                                        s.type?.toLowerCase().includes(q)
                                      );
                                    })
                                    .map((s) => {
                                      const isSelected = effectiveIds.some(
                                        (sid) =>
                                          sid === s.id ||
                                          matchStoreId(s.id, sid) ||
                                          String(s.id).toLowerCase() === String(sid).toLowerCase(),
                                      );

                                      return (
                                        <button
                                          key={s.id}
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleToggleStoreSelection(s.id);
                                          }}
                                          className={`w-full p-2 rounded-lg text-right flex items-center justify-between gap-2 transition-all cursor-pointer ${
                                            isSelected
                                              ? 'bg-emerald-50 border border-emerald-300 text-emerald-950 font-bold'
                                              : 'hover:bg-slate-50 text-slate-800 border border-transparent'
                                          }`}
                                        >
                                          <div className="flex items-center gap-2 overflow-hidden">
                                            <span
                                              className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                                                isSelected
                                                  ? 'bg-emerald-600 border-emerald-600 text-white'
                                                  : 'bg-white border-slate-300'
                                              }`}
                                            >
                                              {isSelected && <Check size={11} strokeWidth={3} />}
                                            </span>
                                            {s.logoUrl || s.logo ? (
                                              <img
                                                src={s.logoUrl || s.logo}
                                                alt=""
                                                className="w-7 h-7 rounded-md object-cover border border-slate-200 shrink-0"
                                              />
                                            ) : (
                                              <span className="w-7 h-7 rounded-md bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold shrink-0">
                                                <StoreIcon size={14} />
                                              </span>
                                            )}
                                            <div className="truncate">
                                              <div className="flex items-center gap-1.5">
                                                <span className="text-[11px] font-bold text-slate-900">{s.name}</span>
                                                <span
                                                  className={`text-[8px] px-1 py-0.2 rounded font-bold ${
                                                    s.status === 'closed'
                                                      ? 'bg-rose-100 text-rose-800'
                                                      : 'bg-emerald-100 text-emerald-800'
                                                  }`}
                                                >
                                                  {s.status === 'closed' ? 'مغلق' : 'مفتوح'}
                                                </span>
                                              </div>
                                              <p className="text-[9px] text-slate-500 truncate mt-0.5">
                                                {s.locationInDistrict ? s.locationInDistrict.replace(/^الحي الحكومي - /g, '') : (s.preciseAddress || s.type)}
                                              </p>
                                            </div>
                                          </div>
                                        </button>
                                      );
                                    })}
                                </div>
                              </div>
                            </>
                          )}
                        </div>
                      ) : (
                        <input type="hidden" name="storeId" value={primaryStoreId} />
                      )}

                      {/* Always-visible Operational Duty Selector */}
                      <div className="bg-white rounded-lg p-2.5 border border-emerald-200 shadow-2xs space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[11px] font-bold text-emerald-950">
                            المهمة التشغيلية بالمتجر *
                          </label>
                          <span className="text-[9px] text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded font-bold">
                            يمكن تغييرها في أي وقت
                          </span>
                        </div>
                        <input type="hidden" name="duty" value={formDuty} />
                        <div className={`grid grid-cols-2 ${canAssignManager ? 'sm:grid-cols-4' : 'sm:grid-cols-3'} gap-2`}>
                          {canAssignManager && (
                            <button
                              type="button"
                              onClick={() => setFormDuty('manager')}
                              className={`px-2.5 py-2 rounded-lg border text-right transition-all cursor-pointer ${
                                formDuty === 'manager'
                                  ? 'border-teal-700 bg-teal-50 text-teal-950 ring-2 ring-teal-700/15 shadow-xs'
                                  : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100 text-slate-700'
                              }`}
                            >
                              <p className="font-bold text-[11px] text-slate-900">
                                {isMultiBranch ? 'مدير الفروع' : 'مدير المتجر'}
                              </p>
                              <p className="text-[9px] text-slate-500 mt-0.5">
                                {isMultiBranch ? 'صلاحية كاملة على الفروع' : 'صلاحية كاملة للمتجر'}
                              </p>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setFormDuty('cashier')}
                            className={`px-2.5 py-2 rounded-lg border text-right transition-all cursor-pointer ${
                              formDuty === 'cashier'
                                ? 'border-emerald-600 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-600/15 shadow-xs'
                                : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100 text-slate-700'
                            }`}
                          >
                            <p className="font-bold text-[11px] text-slate-900">كاشير</p>
                            <p className="text-[9px] text-slate-500 mt-0.5">استقبال الطلبات فقط</p>
                          </button>
                          <button
                            type="button"
                            onClick={() => setFormDuty('accountant')}
                            className={`px-2.5 py-2 rounded-lg border text-right transition-all cursor-pointer ${
                              formDuty === 'accountant'
                                ? 'border-blue-600 bg-blue-50 text-blue-950 ring-2 ring-blue-600/15 shadow-xs'
                                : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100 text-slate-700'
                            }`}
                          >
                            <p className="font-bold text-[11px] text-slate-900">محاسب</p>
                            <p className="text-[9px] text-slate-500 mt-0.5">التقارير والورديات فقط</p>
                          </button>
                          <button
                            type="button"
                            onClick={() => setFormDuty('preparer')}
                            className={`px-2.5 py-2 rounded-lg border text-right transition-all cursor-pointer ${
                              formDuty === 'preparer'
                                ? 'border-orange-600 bg-orange-50 text-orange-950 ring-2 ring-orange-600/15 shadow-xs'
                                : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100 text-slate-700'
                            }`}
                          >
                            <p className="font-bold text-[11px] text-slate-900">تحضير الطلبات</p>
                            <p className="text-[9px] text-slate-500 mt-0.5">شاشة المطبخ فقط</p>
                          </button>
                        </div>
                      </div>

                      {/* Store Details & Auto Address Display Card */}
                      {activeMerchantStore && (
                        <div className="bg-white rounded-lg p-2.5 border border-emerald-300 shadow-2xs space-y-2">
                          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                            <div className="flex items-center gap-2">
                              {activeMerchantStore.logoUrl || activeMerchantStore.logo ? (
                                <img
                                  src={activeMerchantStore.logoUrl || activeMerchantStore.logo}
                                  alt=""
                                  className="w-7 h-7 rounded-md object-cover border border-slate-200"
                                />
                              ) : (
                                <span className="w-7 h-7 rounded-md bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold">
                                  <StoreIcon size={14} />
                                </span>
                              )}
                              <div>
                                <h4 className="font-bold text-[11px] text-slate-900 flex items-center gap-1.5">
                                  <span>{activeMerchantStore.name}</span>
                                  <span className={`text-[9px] px-1 py-0.2 rounded font-bold ${
                                    activeMerchantStore.status === 'closed'
                                      ? 'bg-rose-100 text-rose-800'
                                      : 'bg-emerald-100 text-emerald-800'
                                  }`}>
                                    {activeMerchantStore.status === 'closed' ? 'مغلق' : 'نشط ✓'}
                                  </span>
                                </h4>
                                <p className="text-[10px] text-slate-500">{activeMerchantStore.type || 'متجر مسجل بالمنصة'}</p>
                              </div>
                            </div>

                            {formLatitude && formLongitude && (
                              <a
                                href={`https://maps.google.com/?q=${formLatitude},${formLongitude}`}
                                target="_blank"
                                rel="noreferrer"
                                className="h-6 px-2 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 rounded-md font-bold text-[10px] flex items-center gap-1 transition-colors"
                              >
                                <ExternalLink size={10} />
                                <span>الخريطة</span>
                              </a>
                            )}
                          </div>

                          {/* Verified Store Address */}
                          <div className="bg-emerald-50/70 border border-emerald-200/90 rounded-md p-2 space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-bold text-emerald-950 flex items-center gap-1">
                                <MapPin size={12} className="text-emerald-700" />
                                <span>العنوان المعتمد للمتجر:</span>
                              </span>
                              <span className="text-[9px] text-emerald-800 font-bold bg-white px-1.5 py-0.2 rounded border border-emerald-300">
                                ✓ موثق بالنظام
                              </span>
                            </div>
                            <input
                              name="locationAddress"
                              value={formAddress || storeAddress}
                              onChange={(e) => setFormAddress(e.target.value)}
                              className="w-full h-8 px-2.5 border border-emerald-300 rounded-lg text-[11px] bg-white font-bold text-slate-900 focus:outline-none focus:border-emerald-600"
                              placeholder="عنوان المتجر المعتمد"
                            />
                            {formLatitude && formLongitude && (
                              <p className="text-[9px] text-slate-500 font-mono dir-ltr text-right">
                                {formLatitude}, {formLongitude}
                              </p>
                            )}
                          </div>

                          {/* Delivery Settings */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
                            <div>
                              <label className="block text-slate-600 font-bold mb-0.5 text-[10px]">نصف قطر التغطية (كم)</label>
                              <input
                                name="coverageRadiusKm"
                                type="number"
                                step="0.5"
                                min="1"
                                max="50"
                                defaultValue={activeMerchantStore.coverageRadiusKm || editingUser?.coverageRadiusKm || 8}
                                className="w-full h-8 px-2.5 border border-slate-300 rounded-lg text-[11px] bg-white"
                              />
                            </div>

                            <div>
                              <label className="block text-slate-600 font-bold mb-0.5 text-[10px]">طريقة التوصيل الموصى بها</label>
                              <select
                                name="preferredDeliveryMethod"
                                defaultValue={activeMerchantStore.preferredDeliveryMethod || editingUser?.preferredDeliveryMethod || 'auto'}
                                className="w-full h-8 px-2 border border-slate-300 rounded-lg text-[11px] bg-white"
                              >
                                <option value="auto">تلقائي حسب المسافة</option>
                                <option value="bicycle">دراجة هوائية (&lt; 2 كم)</option>
                                <option value="motorcycle">دراجة نارية بصندوق عازل (2-8 كم)</option>
                                <option value="car">سيارة نقل (&gt; 8 كم)</option>
                              </select>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Hidden synchronized location inputs for form submission */}
                      <input type="hidden" name="latitude" value={formLatitude} />
                      <input type="hidden" name="longitude" value={formLongitude} />
                    </div>
                  );
                })()}

                {/* Role Specific: Courier KYC Profile */}
                {formRole === 'courier' && (
                  <div className="bg-amber-50/40 border border-amber-200/80 rounded-xl p-2.5 sm:p-3 space-y-2.5">
                    <div className="flex items-center justify-between border-b border-amber-200/60 pb-1.5">
                      <h3 className="text-[11px] font-bold text-amber-950 flex items-center gap-1.5">
                        <Bike size={13} className="text-amber-700" />
                        <span>3. ملف التحقق والاعتماد الجنائي والطبي للمندوب (KYC كامل)</span>
                      </h3>
                      <span className="text-[9px] bg-amber-200/80 text-amber-900 px-1.5 py-0.5 rounded font-bold">
                        معايير السلامة والأمان
                      </span>
                    </div>

                    {/* Fleet vs Store Dedicated Assignment (Admin Only) */}
                    {!fixedStoreId && (
                      <div className="rounded-xl border border-amber-200/80 bg-white p-2.5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-[11px] font-black text-slate-900 flex items-center gap-1.5">
                            <Building2 size={13} className="text-[#FF5900]" />
                            <span>تبعية المندوب ونوع التوصيل</span>
                          </h4>
                          <span className="text-[10px] font-bold text-slate-500">
                            {selectedStoreId ? 'مخصص لتوصيل متجر محدد فقط' : 'متاح لجميع الطلبات القريبة وفولت'}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedStoreId('')}
                            className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-right text-[11px] font-bold transition-colors cursor-pointer ${
                              !selectedStoreId
                                ? 'border-[#FF5900] bg-[#fff0e7] text-[#0F172A]'
                                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-white'
                            }`}
                          >
                            <span className="flex items-center gap-1.5">
                              <Bike size={14} className={!selectedStoreId ? 'text-[#FF5900]' : 'text-slate-400'} />
                              <span>أسطول سنجوب الحر (عام)</span>
                            </span>
                            {!selectedStoreId && <CheckCircle2 size={14} className="text-[#FF5900] shrink-0" />}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (!selectedStoreId && stores[0]?.id) {
                                setSelectedStoreId(stores[0].id);
                              }
                            }}
                            className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-right text-[11px] font-bold transition-colors cursor-pointer ${
                              selectedStoreId
                                ? 'border-[#FF5900] bg-[#fff0e7] text-[#0F172A]'
                                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-white'
                            }`}
                          >
                            <span className="flex items-center gap-1.5">
                              <StoreIcon size={14} className={selectedStoreId ? 'text-[#FF5900]' : 'text-slate-400'} />
                              <span>مخصص لمتجر محدد</span>
                            </span>
                            {selectedStoreId && <CheckCircle2 size={14} className="text-[#FF5900] shrink-0" />}
                          </button>
                        </div>

                        {Boolean(selectedStoreId) && (
                          <div>
                            <label className="block text-[10px] font-bold text-slate-600 mb-1">
                              اختر المتجر المخصص له هذا المندوب
                            </label>
                            <select
                              value={selectedStoreId}
                              onChange={(e) => setSelectedStoreId(e.target.value)}
                              className="w-full h-9 px-2.5 border border-slate-300 rounded-lg text-xs bg-white font-bold text-slate-900 focus:border-[#FF5900] focus:outline-none"
                            >
                              {stores.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Group 1: Personal & Contact */}
                    <div className="space-y-1.5">
                      <h4 className="text-[10px] font-black text-slate-700">أ. بيانات الهوية والتواصل:</h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-2.5">
                        <div>
                          <label className="block text-slate-600 font-bold mb-0.5 text-[10px]">اسم الشهرة (المتداول)</label>
                          <input
                            name="nickname"
                            maxLength={80}
                            defaultValue={editingUser?.nickname}
                            placeholder="مثال: كابتن النسر"
                            className="w-full h-8 px-2.5 border border-slate-300 rounded-lg text-[11px] bg-white"
                          />
                        </div>

                        <div>
                          <label className="block text-slate-600 font-bold mb-0.5 text-[10px]">الرقم القومي (اختياري)</label>
                          <input
                            name="nationalId"
                            inputMode="numeric"
                            maxLength={14}
                            dir="ltr"
                            defaultValue={editingUser?.nationalId}
                            placeholder="29801011234567"
                            className="w-full h-8 px-2.5 border border-slate-300 rounded-lg text-[11px] text-right bg-white tracking-widest font-mono"
                          />
                        </div>

                        <div>
                          <label className="block text-slate-600 font-bold mb-0.5 text-[10px]">هاتف الطوارئ (اختياري)</label>
                          <input
                            name="emergencyPhone"
                            inputMode="tel"
                            maxLength={30}
                            dir="ltr"
                            defaultValue={editingUser?.emergencyPhone}
                            placeholder="01298765432"
                            className="w-full h-8 px-2.5 border border-slate-300 rounded-lg text-[11px] text-right bg-white"
                          />
                        </div>

                        <div>
                          <label className="block text-slate-600 font-bold mb-0.5 text-[10px]">حالة الاعتماد التشغيلي</label>
                          <select
                            name="courierStatus"
                            defaultValue={editingUser ? (editingUser.courierStatus || 'active') : 'active'}
                            className="w-full h-8 px-2 border border-slate-300 rounded-lg text-[11px] bg-white font-bold"
                          >
                            <option value="active">نشط ومتاح لاستقبال الطلبات ✓</option>
                            <option value="pending">قيد الفحص والتوثيق ⏳</option>
                            <option value="suspended">موقوف مؤقتاً ✕</option>
                          </select>
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-slate-600 font-bold mb-0.5 text-[10px]">العنوان الحالي الفعلي (اختياري)</label>
                          <input
                            name="currentAddress"
                            maxLength={200}
                            defaultValue={editingUser?.currentAddress}
                            placeholder="الشارع والمنطقة السكنية الحالية"
                            className="w-full h-8 px-2.5 border border-slate-300 rounded-lg text-[11px] bg-white"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-slate-600 font-bold mb-0.5 text-[10px]">العنوان المسجل بالبطاقة (اختياري)</label>
                          <input
                            name="idCardAddress"
                            maxLength={200}
                            defaultValue={editingUser?.idCardAddress}
                            placeholder="العنوان الرسمي المدون بالبطاقة"
                            className="w-full h-8 px-2.5 border border-slate-300 rounded-lg text-[11px] bg-white"
                          />
                        </div>

                        <div className="sm:col-span-4 bg-amber-50 p-2 sm:p-2.5 rounded-lg border border-amber-200">
                          <label className="block text-amber-950 font-bold mb-0.5 flex items-center gap-1.5 text-[10px]">
                            <StoreIcon size={12} className="text-amber-700" />
                            <span>جهة التبعية والتشغيل (أسطول عام أو مندوب خاص بمتجر)</span>
                          </label>
                          <select
                            name="courierStoreId"
                            value={selectedStoreId}
                            onChange={(e) => setSelectedStoreId(e.target.value)}
                            className="w-full h-8 px-2.5 border border-amber-300 rounded-lg text-[11px] bg-white font-bold text-slate-800 focus:outline-none focus:border-amber-600"
                          >
                            <option value="">أسطول حر وعام (يخدم كل المتاجر والطلبات في كافة المناطق)</option>
                            {stores.map((s) => (
                              <option key={s.id} value={s.id}>
                                مندوب خاص وحصري لـ: {s.name} ({s.locationInDistrict ? s.locationInDistrict.replace(/^الحي الحكومي - /g, '') : s.type})
                              </option>
                            ))}
                          </select>
                          <p className="text-[9px] text-amber-900/80 mt-0.5 leading-tight">
                            إذا تم تخصيص المندوب لمتجر معين، يُعطى الأولوية الحصرية في استلام طلبات ذلك المتجر ويظهر في لوحة التاجر ضمن طاقمه الخاص.
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Group 2: Vehicle & Equipment (Compact & Accordion) */}
                    <div className="space-y-2 pt-1 border-t border-amber-200/60">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-slate-600 font-bold mb-0.5 text-[10px]">وسيلة التوصيل المعتمدة *</label>
                          <select
                            name="vehicleType"
                            value={formVehicleType}
                            onChange={(e) => setFormVehicleType(e.target.value)}
                            className="w-full h-8 px-2 border border-slate-300 rounded-lg text-[11px] bg-white font-bold"
                          >
                            <option value="motorcycle">دراجة نارية (موتسيكل)</option>
                            <option value="bicycle">دراجة هوائية (عجلة)</option>
                            <option value="car">سيارة نقل / ملاكي</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-slate-600 font-bold mb-0.5 text-[10px]">رقم اللوحة / رخصة المركبة</label>
                          <input
                            name="vehiclePlate"
                            maxLength={30}
                            defaultValue={editingUser?.vehiclePlate}
                            placeholder="مثال: س ع ق 1 9 4"
                            className="w-full h-8 px-2.5 border border-slate-300 rounded-lg text-[11px] bg-white"
                          />
                        </div>
                      </div>

                      {/* Equipment Checkbox */}
                      <label className="flex items-center gap-1.5 cursor-pointer font-bold text-[10px] text-slate-700">
                        <input
                          type="checkbox"
                          name="hasThermalBox"
                          defaultChecked={editingUser?.hasThermalBox ?? true}
                          className="rounded text-teal-600 focus:ring-teal-500 w-3.5 h-3.5 cursor-pointer"
                        />
                        <span>مجهز بصندوق / حقيبة حرارية عازلة لحفظ سخونة وجودة الوجبات</span>
                      </label>

                      {/* Optional Advanced Vehicle & KYC Details */}
                      <details className="group border border-slate-200 rounded-lg p-2 bg-slate-50/70 text-[10px]">
                        <summary className="font-bold text-slate-700 cursor-pointer flex items-center justify-between list-none">
                          <span className="flex items-center gap-1">
                            <span>📄 بيانات الرخصة والفحص الطبي والجنائي (اختياري / متقدم)</span>
                          </span>
                          <span className="text-[9px] text-slate-400 group-open:rotate-180 transition font-mono">▼</span>
                        </summary>

                        <div className="pt-2 space-y-2 border-t border-slate-200 mt-2">
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                            <div>
                              <label className="block text-slate-600 font-bold mb-0.5 text-[9px]">ماركة وموديل المركبة</label>
                              <input name="vehicleMake" maxLength={60} defaultValue={editingUser?.vehicleMake} placeholder="دايون / هوندا" className="w-full h-7 px-2 border border-slate-300 rounded text-[10px] bg-white"/>
                            </div>
                            <div>
                              <label className="block text-slate-600 font-bold mb-0.5 text-[9px]">سنة الصنع</label>
                              <input name="vehicleYear" type="number" min={1900} max={Number(cairoToday().slice(0,4))+1} defaultValue={editingUser?.vehicleYear} placeholder="2024" className="w-full h-7 px-2 border border-slate-300 rounded text-[10px] bg-white"/>
                            </div>
                            <div>
                              <label className="block text-slate-600 font-bold mb-0.5 text-[9px]">رقم رخصة القيادة</label>
                              <input name="drivingLicenseNumber" maxLength={60} defaultValue={editingUser?.drivingLicenseNumber} placeholder="رقم الرخصة" className="w-full h-7 px-2 border border-slate-300 rounded text-[10px] bg-white"/>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-slate-200">
                            <div>
                              <label className="block text-slate-600 font-bold mb-0.5 text-[9px]">فحص المخدرات</label>
                              <select
                                name="drugTestStatus"
                                defaultValue={editingUser ? (editingUser.drugTestStatus || 'pending') : 'pending'}
                                className="w-full h-7 px-2 border border-slate-300 rounded text-[10px] bg-white font-bold"
                              >
                                <option value="pending">قيد الفحص ⏳</option>
                                <option value="passed">سلبي وخالٍ من المواد المخدرة ✓</option>
                                <option value="failed">غير لائق ✕</option>
                              </select>
                            </div>

                            <div>
                              <label className="block text-slate-600 font-bold mb-0.5 text-[9px]">الصحيفة الجنائية (الفيش)</label>
                              <select
                                name="criminalRecordStatus"
                                defaultValue={editingUser ? (editingUser.criminalRecordStatus || 'pending') : 'pending'}
                                className="w-full h-7 px-2 border border-slate-300 rounded text-[10px] bg-white font-bold"
                              >
                                <option value="pending">قيد الاستخراج ⏳</option>
                                <option value="passed">سليم وخالٍ من السوابق ✓</option>
                                <option value="failed">غير مقبول ✕</option>
                              </select>
                            </div>
                          </div>
                        </div>
                      </details>
                    </div>
                  </div>
                )}

                {/* Role Specific: Admin */}
                {formRole === 'admin' && (
                  <div className="bg-slate-100 border border-slate-300 rounded-xl p-3 space-y-2.5">
                    <h3 className="text-[11px] font-bold text-slate-900 flex items-center gap-1.5">
                      <ShieldCheck size={14} className="text-slate-800" />
                      <span>تخصص وصلاحيات حساب الإدارة</span>
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'call_center', title: 'موظف كول سنتر', desc: 'متابعة الطلبات والمكالمات + التوزيع التلقائي' },
                          { id: 'accountant', title: 'محاسب المنصة', desc: 'التقارير المالية، التسويات، والتحويلات' },
                          { id: 'super_admin', title: 'مدير المنظومة', desc: 'صلاحيات إدارية ومالية شاملة' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setFormAdminDuty(opt.id)}
                          className={`p-2.5 rounded-xl border text-right transition-all cursor-pointer ${
                            formAdminDuty === opt.id
                              ? 'border-orange-600 bg-white text-slate-950 ring-2 ring-orange-600/20 shadow-2xs'
                              : 'border-slate-200 bg-slate-50/70 hover:bg-white text-slate-700'
                          }`}
                        >
                          <p className="text-xs font-black">{opt.title}</p>
                          <p className="text-[10px] text-slate-500 mt-0.5 leading-snug">{opt.desc}</p>
                        </button>
                      ))}
                    </div>
                    <p className="text-[10px] text-slate-600 leading-relaxed">
                      يمنح هذا الحساب صلاحية الاطلاع على كافة أقسام لوحة الإدارة، وتظهر حسابات الكول سنتر تلقائياً في طابور توزيع المكالمات.
                    </p>
                  </div>
                )}

                {Object.keys(fieldErrors).length > 0 && (
                  <div role="alert" className="p-2.5 border border-red-200 bg-red-50 text-red-800 rounded-xl text-[11px]">
                    <strong>صحح البيانات التالية:</strong>
                    <ul className="mt-1 list-disc list-inside">
                      {Object.entries(fieldErrors).map(([field, message]) => (
                        <li key={field}>
                          <button
                            type="button"
                            className="text-right underline py-0.5 cursor-pointer"
                            onClick={() => {
                              const form = document.getElementById('user-mgmt-form') as HTMLFormElement;
                              const control = form?.elements?.namedItem(field) as HTMLInputElement;
                              control?.focus();
                            }}
                          >
                            {message}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </form>
            </div>

            {/* Modal Footer */}
            <div className="py-2.5 px-4 border-t border-slate-200/80 bg-slate-50/70 rounded-b-2xl flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  form="user-mgmt-form"
                  disabled={busy}
                  className="px-4 py-2 bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white font-bold text-xs rounded-lg shadow-2xs transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Check size={14} />
                  <span>{busy ? 'جارٍ حفظ البيانات...' : 'حفظ بيانات المستخدم'}</span>
                </button>
                <button
                  type="button"
                  onClick={closeFormModal}
                  disabled={busy}
                  className="px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold text-xs rounded-lg transition-colors cursor-pointer"
                >
                  إلغاء الأمر
                </button>
              </div>


            </div>
          </div>
        </div>
      )}

      {/* Account Access Dialog (إرسال بيانات الدخول المعتمدة عبر واتساب) */}
      {accessAccount && (
        <AccountAccessDialog
          uid={accessAccount.uid}
          email={accessAccount.email}
          role={accessAccount.role}
          duty={accessAccount.duty}
          fullName={accessAccount.fullName}
          phone={accessAccount.phone}
          password={accessAccount.password}
          storeName={accessAccount.storeName}
          onClose={() => setAccessAccount(null)}
        />
      )}

      {/* 6. POP-UP MODAL: Full Comprehensive Profile Inspection (نهج بطاقة المعاينة الشاملة - زر العين) */}
      {viewingUser && (() => {
        const cleanViewingName = sanitizeDisplayName(viewingUser.fullName, viewingUser.role, viewingUser.email);
        return (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-3xl w-full border border-slate-200 shadow-2xl flex flex-col max-h-[92vh] animate-fadeIn">
            {/* Modal Header */}
            <div className="p-3.5 sm:p-4 border-b border-slate-100 flex items-center justify-between shrink-0 bg-slate-50/70 rounded-t-2xl">
              <div className="flex items-center gap-3">
                {viewingUser.avatarUrl ? (
                  <img
                    src={viewingUser.avatarUrl}
                    alt={cleanViewingName}
                    referrerPolicy="no-referrer"
                    onError={(e) => { (e.currentTarget as HTMLElement).style.display = 'none'; }}
                    className="w-12 h-12 rounded-full object-cover border-2 border-teal-600 shadow-xs shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-teal-100 text-teal-800 flex items-center justify-center font-bold text-base border border-teal-200 shrink-0">
                    {cleanViewingName.charAt(0).toUpperCase()}
                  </div>
                )}
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <ShieldCheck size={16} className="text-teal-700" />
                      <span>{cleanViewingName}</span>
                    </h3>
                  {!viewingUser.disabled ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                      نشط ✓
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                      موقوف ✕
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 font-body mt-0.5">{viewingUser.phone || viewingUser.email || (roleNames[viewingUser.role] || viewingUser.role)}</p>
              </div>
            </div>

              <button
                type="button"
                onClick={() => setViewingUser(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-200/60 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {/* Section 1: Personal & Identity */}
              <div>
                <h4 className="text-xs font-bold text-slate-800 mb-2 flex items-center gap-1.5">
                  <UserCheck size={14} className="text-teal-700" />
                  <span>البيانات الشخصية والهوية</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                    <span className="text-slate-400 font-bold block mb-0.5 text-[10px]">الاسم الكامل والشهرة</span>
                    <span className="font-black text-slate-800">
                      {cleanViewingName} {viewingUser.nickname ? `(شهرة: ${viewingUser.nickname})` : ''}
                    </span>
                  </div>

                  <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                    <span className="text-slate-400 font-bold block mb-0.5 text-[10px]">الدور والتصنيف</span>
                    <span className="font-black text-slate-800">{roleNames[viewingUser.role] || viewingUser.role}</span>
                  </div>

                  <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                    <span className="text-slate-400 font-bold block mb-0.5 text-[10px]">الرقم القومي (14 رقماً)</span>
                    <span className="font-mono font-bold text-slate-800 tracking-wider">
                      {viewingUser.nationalId || '—'}
                    </span>
                  </div>

                  <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                    <span className="text-slate-400 font-bold block mb-0.5 text-[10px]">أرقام التواصل</span>
                    <span className="font-bold text-slate-800">
                      هاتف: {viewingUser.phone || '—'} · طوارئ: {viewingUser.emergencyPhone || '—'}
                    </span>
                  </div>

                  <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                    <span className="text-slate-400 font-bold block mb-0.5 text-[10px]">العنوان الحالي الفعلي</span>
                    <span className="font-medium text-slate-800">{viewingUser.currentAddress || '—'}</span>
                  </div>

                  <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                    <span className="text-slate-400 font-bold block mb-0.5 text-[10px]">العنوان المسجل بالبطاقة</span>
                    <span className="font-medium text-slate-800">{viewingUser.idCardAddress || '—'}</span>
                  </div>
                </div>
              </div>

              {viewingUser.role === 'employee' && (
                <div>
                  <h4 className="text-xs font-bold text-slate-800 mb-2 flex items-center gap-1.5">
                    <Bell size={14} className="text-teal-700" />
                    <span>رغبات التواصل</span>
                  </h4>
                  {viewingUser.contactPreferences ? (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {([
                        ['إشعارات الطلبات والعروض', viewingUser.contactPreferences.push],
                        ['الفاتورة على البريد', viewingUser.contactPreferences.invoiceEmails],
                        ['العروض على البريد', viewingUser.contactPreferences.offerEmails],
                      ] as const).map(([label, on]) => (
                        <div key={label} className="bg-slate-50 p-2.5 rounded-lg border border-slate-200 flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-700">{label}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${on ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-300'}`}>
                            {on ? 'موافق' : 'رافض'}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="m-0 text-slate-500 font-bold">تعذر قراءة رغبات التواصل الآن.</p>
                  )}
                </div>
              )}

              {/* Section 2: Safety & Clearances (KYC) */}
              {viewingUser.role === 'courier' && (
                <div>
                  <h4 className="text-xs font-bold text-amber-900 mb-2 flex items-center gap-1.5">
                    <Shield size={14} className="text-amber-700" />
                    <span>التوثيق والسلامة والفحص الطبي والجنائي</span>
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="bg-amber-50/60 p-2.5 rounded-lg border border-amber-200">
                      <span className="text-amber-800 font-bold block mb-0.5 text-[10px]">تحليل المخدرات</span>
                      <span className="font-bold text-slate-800">
                        {viewingUser.drugTestStatus === 'passed' ? 'سلبي معتمد (سليم وخالٍ من المخدرات) ✓' : viewingUser.drugTestStatus === 'failed' ? 'إيجابي ✕' : 'قيد الفحص'}
                        {viewingUser.drugTestDate ? ` — تاريخ: ${viewingUser.drugTestDate}` : ''}
                      </span>
                    </div>

                    <div className="bg-amber-50/60 p-2.5 rounded-lg border border-amber-200">
                      <span className="text-amber-800 font-bold block mb-0.5 text-[10px]">صحيفة الحالة الجنائية (الفيش)</span>
                      <span className="font-bold text-slate-800">
                        {viewingUser.criminalRecordStatus === 'passed' ? 'سليم وخالٍ من السوابق والأحكام ✓' : 'غير متوفر / قيد الاستخراج'}
                        {viewingUser.criminalRecordDate ? ` — تاريخ: ${viewingUser.criminalRecordDate}` : ''}
                      </span>
                    </div>

                    <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                      <span className="text-slate-400 font-bold block mb-0.5 text-[10px]">رخصة القيادة وتاريخ انتهائها</span>
                      <span className="font-bold text-slate-800">
                        رقم: {viewingUser.drivingLicenseNumber || '—'} · انتهاء: {viewingUser.licenseExpiryDate || '—'}
                      </span>
                    </div>

                    <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                      <span className="text-slate-400 font-bold block mb-0.5 text-[10px]">المركبة وتجهيزات الحفظ الحراري</span>
                      <span className="font-bold text-slate-800 block">
                        {vehicleNames[viewingUser.vehicleType || ''] || viewingUser.vehicleType || '—'}
                        {viewingUser.vehicleModel ? ` (${viewingUser.vehicleModel})` : ''}
                        {viewingUser.vehiclePlate ? ` - لوحة [${viewingUser.vehiclePlate}]` : ''}
                      </span>
                      <div className="flex items-center gap-3 text-[11px] text-teal-800 font-bold mt-1">
                        {viewingUser.hasThermalBox && <span>صندوق حراري عازل ✓</span>}
                        {viewingUser.hasThermalBackpack && <span>شنطة ظهر حرارية ✓</span>}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Section 3: Merchant & GPS Location */}
              {viewingUser.coordinates && (
                <div className="bg-emerald-50 p-3 rounded-xl border border-emerald-200 space-y-2">
                  <h4 className="text-xs font-bold text-emerald-950 flex items-center gap-1.5">
                    <MapPin size={14} className="text-emerald-700" />
                    <span>الموقع الجغرافي الدقيق (GPS High-Precision)</span>
                  </h4>

                  {(viewingUser.locationAddress || viewingUser.currentAddress) && (
                    <div className="bg-white/90 p-2.5 rounded-lg border border-emerald-200 text-xs text-emerald-950">
                      <span className="font-bold text-emerald-900 block mb-0.5 text-[11px]">العنوان التفصيلي المسجل:</span>
                      <span className="font-medium text-slate-800 leading-relaxed">
                        {viewingUser.locationAddress || viewingUser.currentAddress}
                      </span>
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="font-mono text-emerald-900 font-bold text-xs">
                      خط العرض: {viewingUser.coordinates.latitude} · خط الطول: {viewingUser.coordinates.longitude}
                    </span>
                    <a
                      href={`https://maps.google.com/?q=${viewingUser.coordinates.latitude},${viewingUser.coordinates.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-1 bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-100 rounded-md font-bold text-xs flex items-center gap-1 transition-colors self-start"
                    >
                      <ExternalLink size={12} />
                      <span>فتح خرائط جوجل مباشرة</span>
                    </a>
                  </div>
                  <p className="text-[11px] text-emerald-800">
                    نطاق التغطية: {viewingUser.coverageRadiusKm || 8} كم · طريقة التوصيل الموصى بها: {viewingUser.preferredDeliveryMethod === 'bicycle' ? 'دراجة هوائية' : viewingUser.preferredDeliveryMethod === 'motorcycle' ? 'دراجة نارية بصندوق عازل' : 'تلقائي حسب المسافة'}
                  </p>
                </div>
              )}

              {/* Section 4: System & Metadata */}
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1 text-[11px] text-slate-500">
                <div className="flex items-center justify-between">
                  <span>البريد الإلكتروني: <strong className="text-slate-700" dir="ltr">{viewingUser.email}</strong> ({viewingUser.emailVerified !== false ? 'موثق ✓' : 'غير موثق'})</span>
                  <span>الرصيد المالي المسجل: <strong className="text-slate-800 font-mono">{formatEGP(Number(viewingUser.walletBalance) || 0)}</strong></span>
                </div>
                <div className="flex items-center justify-between text-[10px]">
                  <span>تاريخ الإنشاء: {new Date(viewingUser.createdAt).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' })}</span>
                  <span>آخر تسجيل دخول: {viewingUser.lastSignInAt ? new Date(viewingUser.lastSignInAt).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' }) : 'لم يسجل الدخول بعد'}</span>
                </div>
              </div>
            </div>

            {/* Modal Footer with Actions */}
            <div className="p-4 border-t border-slate-200/80 bg-slate-50/70 rounded-b-2xl flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const u = viewingUser;
                    setViewingUser(null);
                    openEditForm(u);
                  }}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Edit3 size={14} />
                  <span>تعديل هذا السجل</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleToggleStatus(viewingUser)}
                  className={`px-3 py-2 border rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    viewingUser.disabled
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {viewingUser.disabled ? 'تفعيل الحساب' : 'إيقاف الحساب مؤقتاً'}
                </button>
              </div>

              <button
                type="button"
                onClick={() => setViewingUser(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* 7. Modal for Delete Confirmation */}
      {deleteConfirmationUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-200 p-5 shadow-2xl animate-fadeIn space-y-4">
            <div className="flex items-center gap-2 text-rose-600">
              <AlertCircle size={22} />
              <h3 className="text-base font-black">تأكيد حذف الحساب نهائياً</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              هل أنت متأكد من حذف حساب (<strong>{deleteConfirmationUser.fullName || deleteConfirmationUser.email}</strong>)؟ سيتم إلغاء صلاحياته وحذف حسابه نهائياً من المنظومة. الحسابات المرتبطة بطلبات تشغيل لا يمكن حذفها؛ عطّلها بدلًا من ذلك.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmationUser(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => handleDeleteConfirm(deleteConfirmationUser)}
                disabled={busy}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold cursor-pointer"
              >
                {busy ? 'جارٍ الحذف...' : 'نعم، حذف الحساب'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
