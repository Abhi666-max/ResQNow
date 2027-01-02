import { type Href, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';

import MapLibre from '@/utils/maplibre';
import { TripMap } from '@/components/TripMap';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppButton } from '@/components/AppButton';
import { AdminHeader } from '@/components/admin/AdminHeader';
import { AdminNavigation } from '@/components/admin/AdminNavigation';
import { RoleHeaderBar } from '@/components/RoleHeaderBar';
import { SimulatedBadge } from '@/components/SimulatedBadge';
import {
  adminAssignDriverToAmbulance,
  adminSetDriverAvailability,
  adminCancelRequest,
  adminCreateAmbulance,
  adminUpdateAmbulance,
  adminCreateHospital,
  adminUpdateHospital,
  adminProvisionDriver,
  adminRetryDispatch,
  fetchFleetOverview,
  type FleetOverview,
  toggleAmbulanceActive,
  adminResetSimulatedAmbulance,
  toggleHospitalActive,
  toggleHospitalVerification,
} from '@/services/admin';
import { supabase } from '@/services/supabase';
import { fetchRouteEta, type RouteEtaResult } from '@/services/routing';
import { getFleetGpsStatus } from '@/utils/gpsStatus';
import { useAuthStore } from '@/stores/authStore';

type AdminTab =
  | 'overview'
  | 'map'
  | 'fleet'
  | 'drivers'
  | 'requests'
  | 'hospitals'
  | 'analytics'
  | 'audit';

export default function AdminHomeScreen() {
  const router = useRouter();
  const profile = useAuthStore((s) => s.profile);
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedMapEntity, setSelectedMapEntity] = useState<
    | { kind: 'driver'; id: string }
    | { kind: 'hospital'; id: string }
    | { kind: 'patient'; id: string }
    | null
  >(null);
  const [signingOut, setSigningOut] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [overview, setOverview] = useState<FleetOverview | null>(null);

  const [fleetSearch, setFleetSearch] = useState('');
  const [fleetTypeFilter, setFleetTypeFilter] = useState<string>('ALL');
  const [driverSearch, setDriverSearch] = useState('');
  const [driverStatusFilter, setDriverStatusFilter] = useState<'ALL' | 'ONLINE' | 'OFFLINE' | 'UNASSIGNED'>('ALL');
  const [auditSearch, setAuditSearch] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState<string>('ALL');
  const [detailDriverId, setDetailDriverId] = useState<string | null>(null);
  const [detailAmbId, setDetailAmbId] = useState<string | null>(null);
  const [requestSearch, setRequestSearch] = useState('');
  const [requestFilter, setRequestFilter] = useState<'all' | 'active' | 'closed'>('all');
  const [hospitalSearch, setHospitalSearch] = useState('');
  const [hospitalCapFilter, setHospitalCapFilter] = useState<string>('all');

  // Admin modals state
  const [ambModalOpen, setAmbModalOpen] = useState(false);
  const [newVehNum, setNewVehNum] = useState('');
  const [newVehType, setNewVehType] = useState<'BLS' | 'ALS' | 'ICU' | 'Maternity'>('ALS');
  const [newVehLat, setNewVehLat] = useState('');
  const [newVehLng, setNewVehLng] = useState('');

  const [assignAmbId, setAssignAmbId] = useState<string | null>(null);
  const [assignDrvId, setAssignDrvId] = useState<string | null>(null);

  useEffect(() => {
    if (!actionMsg) return;
    const timer = setTimeout(() => setActionMsg(null), 4000);
    return () => clearTimeout(timer);
  }, [actionMsg]);

  const [drvModalOpen, setDrvModalOpen] = useState(false);
  const [newDrvName, setNewDrvName] = useState('');
  const [newDrvEmail, setNewDrvEmail] = useState('');
  const [newDrvPhone, setNewDrvPhone] = useState('');
  const [newDrvPassword, setNewDrvPassword] = useState('');

  const [hospModalOpen, setHospModalOpen] = useState(false);
  const [newHospName, setNewHospName] = useState('');
  const [newHospAddr, setNewHospAddr] = useState('');
  const [newHospLat, setNewHospLat] = useState('');
  const [newHospLng, setNewHospLng] = useState('');
  const [newHospCaps, setNewHospCaps] = useState<string[]>(['general']);

  const [submittingModal, setSubmittingModal] = useState(false);

  const [editAmbId, setEditAmbId] = useState<string | null>(null);
  const [editVehNum, setEditVehNum] = useState('');
  const [editVehType, setEditVehType] = useState<'BLS' | 'ALS' | 'ICU'>('BLS');
  const [editVehLat, setEditVehLat] = useState('');
  const [editVehLng, setEditVehLng] = useState('');

  const [editHospId, setEditHospId] = useState<string | null>(null);
  const [editHospName, setEditHospName] = useState('');
  const [editHospAddr, setEditHospAddr] = useState('');
  const [editHospLat, setEditHospLat] = useState('');
  const [editHospLng, setEditHospLng] = useState('');
  const [editHospCaps, setEditHospCaps] = useState<string[]>([]);
  const [adminTrackedRoute, setAdminTrackedRoute] = useState<RouteEtaResult | null>(null);

  const loadOverview = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const data = await fetchFleetOverview();
      setOverview(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load fleet overview.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();

    const channel = supabase
      .channel('admin-fleet-command')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'emergency_requests' },
        () => {
          void loadOverview();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ambulances' },
        () => {
          void loadOverview();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'hospitals' },
        () => {
          void loadOverview();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadOverview]);

  // Fetch live road route for Admin-tracked driver using the exact same destination
  // logic and fetchRouteEta service as Patient and Driver.
  useEffect(() => {
    if (selectedMapEntity?.kind !== 'driver') {
      setAdminTrackedRoute(null);
      return;
    }

    const trackedAmb = (overview?.ambulances ?? []).find((a) => a.id === selectedMapEntity.id);
    const trackedReq = trackedAmb
      ? (overview?.requests ?? []).find(
          (r) =>
            r.ambulance_id === trackedAmb.id &&
            ['assigned', 'en_route', 'arrived', 'in_transit'].includes(r.status)
        )
      : undefined;

    if (!trackedAmb || !trackedReq) {
      setAdminTrackedRoute(null);
      return;
    }

    const isHospitalLeg =
      (trackedReq.status === 'arrived' || trackedReq.status === 'in_transit') &&
      trackedReq.hospital_lat != null &&
      trackedReq.hospital_lng != null;

    const destLat = isHospitalLeg ? trackedReq.hospital_lat! : trackedReq.pickup_lat;
    const destLng = isHospitalLeg ? trackedReq.hospital_lng! : trackedReq.pickup_lng;

    let cancelled = false;
    setAdminTrackedRoute(null);

    void fetchRouteEta({
      originLat: trackedAmb.lat,
      originLng: trackedAmb.lng,
      destLat,
      destLng,
      requestId: trackedReq.id,
    })
      .then((res) => {
        if (!cancelled) setAdminTrackedRoute(res);
      })
      .catch(() => {
        if (!cancelled) setAdminTrackedRoute(null);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedMapEntity, overview]);

  const handleCancelRequest = (requestId: string) => {
    Alert.alert('Cancel Request', 'Cancel this emergency request?', [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Cancel Request',
        style: 'destructive',
        onPress: () => {
          void adminCancelRequest(requestId)
            .then(() => {
              setActionMsg('Request cancelled.');
              return loadOverview(true);
            })
            .catch((err) =>
              setError(err instanceof Error ? err.message : 'Unable to cancel request.')
            );
        },
      },
    ]);
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  const ambulances = overview?.ambulances ?? [];
  const requests = overview?.requests ?? [];
  const drivers = overview?.drivers ?? [];
  const hospitals = overview?.hospitals ?? [];
  const auditLogs = overview?.auditLogs ?? [];

  const fleetGeoJson = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: ambulances.map((a) => ({
        type: 'Feature' as const,
        id: a.id,
        geometry: { type: 'Point' as const, coordinates: [a.lng, a.lat] },
        properties: { status: a.status },
      })),
    }),
    [ambulances]
  );

  const activeFleetCount = ambulances.filter((a) => a.is_active).length;
  const availableCount = ambulances.filter((a) => a.is_active && a.status === 'available').length;
  const onlineDriversCount = ambulances.filter(
    (a) => a.is_active && a.driver_availability === 'online'
  ).length;
  const searchingCount = requests.filter((r) => r.status === 'requested').length;
  const assignedCount = requests.filter((r) => r.status === 'assigned').length;
  const enRouteCount = requests.filter((r) => r.status === 'en_route').length;
  const inTransitCount = requests.filter((r) => r.status === 'in_transit').length;
  const arrivedCount = requests.filter((r) => r.status === 'arrived').length;
  const activeCount =
    searchingCount + assignedCount + enRouteCount + arrivedCount + inTransitCount;
  const completedCount = requests.filter((r) => r.status === 'completed').length;
  const cancelledCount = requests.filter((r) => r.status === 'cancelled').length;
  const verifiedHospitalsCount = hospitals.filter(
    (h) => h.verification_status === 'verified'
  ).length;

  const filteredAmbulances = ambulances.filter((a) => {
    const matchesType = fleetTypeFilter === 'ALL' || a.vehicle_type === fleetTypeFilter;
    const q = fleetSearch.trim().toLowerCase();
    const matchesQuery =
      !q ||
      a.vehicle_number.toLowerCase().includes(q) ||
      a.driver_name.toLowerCase().includes(q);
    return matchesType && matchesQuery;
  });

  const filteredDrivers = drivers.filter((d) => {
    const q = driverSearch.trim().toLowerCase();
    const matchesQuery =
      !q ||
      d.full_name.toLowerCase().includes(q) ||
      (d.phone ?? '').toLowerCase().includes(q);
    if (!matchesQuery) return false;
    const linked = ambulances.find((a) => a.driver_id === d.id);
    if (driverStatusFilter === 'ONLINE') return linked?.driver_availability === 'online';
    if (driverStatusFilter === 'OFFLINE') return Boolean(linked) && linked?.driver_availability !== 'online';
    if (driverStatusFilter === 'UNASSIGNED') return !linked;
    return true;
  });

  const filteredRequests = requests.filter((r) => {
    if (
      requestFilter === 'active' &&
      !['requested', 'assigned', 'en_route', 'arrived', 'in_transit'].includes(r.status)
    ) {
      return false;
    }
    if (
      requestFilter === 'closed' &&
      !['completed', 'cancelled', 'no_ambulance'].includes(r.status)
    ) {
      return false;
    }
    const q = requestSearch.trim().toLowerCase();
    return (
      !q ||
      r.id.toLowerCase().includes(q) ||
      r.emergency_type.toLowerCase().includes(q) ||
      (r.hospital_name ?? '').toLowerCase().includes(q)
    );
  });

  const filteredHospitals = hospitals.filter((h) => {
    const matchesCap =
      hospitalCapFilter === 'all' || h.capabilities.includes(hospitalCapFilter);
    const q = hospitalSearch.trim().toLowerCase();
    const matchesQuery =
      !q ||
      h.name.toLowerCase().includes(q) ||
      h.branch_address.toLowerCase().includes(q);
    return matchesCap && matchesQuery;
  });

  const navItems = [
    { key: 'overview' as const, label: 'Overview' },
    { key: 'map' as const, label: 'Live Map' },
    { key: 'fleet' as const, label: `Fleet (${ambulances.length})` },
    { key: 'drivers' as const, label: `Drivers (${drivers.length})` },
    { key: 'requests' as const, label: `Requests (${requests.length})` },
    { key: 'hospitals' as const, label: `Hospitals (${hospitals.length})` },
    { key: 'analytics' as const, label: 'Analytics' },
    { key: 'audit' as const, label: `Audit (${auditLogs.length})` },
  ];

  const activeNavLabel = navItems.find((n) => n.key === tab)?.label;

  return (
    <SafeAreaView className="flex-1 bg-slate-50">
      <AdminHeader
        adminName={profile?.full_name}
        activeSectionLabel={activeNavLabel}
        onOpenMenu={() => setDrawerOpen(true)}
        onOpenProfile={() => router.push('/(admin)/profile' as Href)}
      />

      <AdminNavigation
        visible={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        activeKey={tab}
        onSelect={setTab}
        items={navItems}
      />

      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 14 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadOverview(true)}
          />
        }
      >
        {error ? (
          <View className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5">
            <Text className="text-xs font-medium text-emergencyDark">{error}</Text>
          </View>
        ) : null}

        {actionMsg ? (
          <View className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5">
            <Text className="text-xs font-medium text-emerald-900">{actionMsg}</Text>
          </View>
        ) : null}

        {tab === 'overview' ? (
          <View className="gap-4">
            <View className="px-1">
              <Text className="text-xl font-heading font-extrabold text-slate-900">Overview</Text>
              <Text className="text-xs text-slate-500 mt-0.5">
                Emergency operations at a glance
              </Text>
            </View>

            {loading ? (
              <View className="bg-white rounded-3xl p-8 border border-slate-200 items-center">
                <ActivityIndicator color="#60A5FA" />
              </View>
            ) : (
              <>
                <View className="flex-row flex-wrap gap-3">
                  {[
                    { label: 'Active Demo Units', value: String(activeFleetCount) },
                    { label: 'Available Demo Units', value: String(availableCount) },
                    { label: 'Online Demo Drivers', value: String(onlineDriversCount) },
                    { label: 'Active Sim Requests', value: String(activeCount) },
                  ].map((kpi) => (
                    <View
                      key={kpi.label}
                      className="w-[48%] bg-white rounded-2xl p-4 border border-slate-200"
                    >
                      <Text className="text-[11px] font-semibold text-[#475569]" numberOfLines={1}>
                        {kpi.label}
                      </Text>
                      <Text className="text-2xl font-heading font-extrabold text-[#172033] mt-1">
                        {kpi.value}
                      </Text>
                    </View>
                  ))}
                </View>

                <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-3">
                  <View className="flex-row items-center justify-between">
                    <Text className="text-xs font-bold uppercase tracking-wider text-[#475569]">
                      Active Emergency Requests ({activeCount})
                    </Text>
                    <AppButton
                      label="View All"
                      variant="outline"
                      size="sm"
                      fullWidth={false}
                      onPress={() => setTab('requests')}
                    />
                  </View>
                  {requests.filter((r) => ['requested', 'assigned', 'en_route', 'arrived', 'in_transit'].includes(r.status)).length === 0 ? (
                    <Text className="text-xs text-[#64748B]">No active emergency requests.</Text>
                  ) : (
                    requests
                      .filter((r) => ['requested', 'assigned', 'en_route', 'arrived', 'in_transit'].includes(r.status))
                      .slice(0, 4)
                      .map((req) => (
                        <View
                          key={req.id}
                          className="rounded-2xl bg-slate-50 border border-slate-200 p-3 flex-row items-center justify-between"
                        >
                          <View className="flex-1 pr-2">
                            <Text className="text-xs font-bold text-[#172033] uppercase">
                              {req.emergency_type} • {req.status.replace('_', ' ')}
                            </Text>
                            <Text className="text-[11px] text-[#475569] mt-0.5">
                              {req.hospital_name ?? `Request ${req.id.slice(0, 8)}`}
                            </Text>
                          </View>
                          <Text className="text-[10px] font-semibold text-[#64748B]">
                            {new Date(req.requested_at).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </Text>
                        </View>
                      ))
                  )}
                </View>

                <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-2.5">
                  <Text className="text-xs font-bold uppercase tracking-wider text-[#475569]">
                    Ambulance Availability
                  </Text>
                  <View className="flex-row justify-between py-1.5 border-b border-slate-200">
                    <Text className="text-xs text-[#475569]">Available Units</Text>
                    <Text className="text-xs font-bold text-[#172033]">
                      {availableCount} / {activeFleetCount}
                    </Text>
                  </View>
                  <View className="flex-row justify-between py-1.5">
                    <Text className="text-xs text-[#475569]">Verified Hospitals</Text>
                    <Text className="text-xs font-bold text-[#172033]">
                      {verifiedHospitalsCount} / {hospitals.length}
                    </Text>
                  </View>
                </View>

                <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-3">
                  <Text className="text-xs font-bold uppercase tracking-wider text-[#475569]">
                    Quick Actions
                  </Text>
                  <View className="flex-row flex-wrap gap-2.5">
                    {[
                      { label: 'Fleet', target: 'fleet' as const },
                      { label: 'Drivers', target: 'drivers' as const },
                      { label: 'Requests', target: 'requests' as const },
                      { label: 'Hospitals', target: 'hospitals' as const },
                    ].map((qa) => (
                      <AppButton
                        key={qa.target}
                        label={qa.label}
                        variant="outline"
                        size="sm"
                        fullWidth={false}
                        className="w-[48%]"
                        onPress={() => setTab(qa.target)}
                      />
                    ))}
                  </View>
                </View>
              </>
            )}
          </View>
        ) : null}

        {tab === 'fleet' ? (
          <View className="gap-4">
            <View className="flex-row flex-wrap gap-3">
              {[
                { label: 'Active Units', value: String(activeFleetCount) },
                {
                  label: 'Inactive Units',
                  value: String(ambulances.filter((a) => !a.is_active).length),
                },
                { label: 'Available', value: String(availableCount) },
                {
                  label: 'On Trip / Busy',
                  value: String(
                    ambulances.filter(
                      (a) =>
                        a.is_active &&
                        ['assigned', 'en_route', 'arrived', 'in_transit'].includes(a.status)
                    ).length
                  ),
                },
                {
                  label: 'Offline',
                  value: String(
                    ambulances.filter((a) => a.is_active && a.driver_availability !== 'online')
                      .length
                  ),
                },
              ].map((stat) => (
                <View
                  key={stat.label}
                  className="w-[48%] bg-white rounded-2xl p-4 border border-slate-200"
                >
                  <Text className="text-[11px] font-semibold text-slate-500">{stat.label}</Text>
                  <Text className="text-2xl font-heading font-extrabold text-slate-900 mt-1">
                    {stat.value}
                  </Text>
                </View>
              ))}
            </View>

            <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-3">
              <View className="flex-row items-center justify-between">
                <Text className="text-base font-heading font-bold text-[#172033]">
                  Ambulance Directory ({filteredAmbulances.length})
                </Text>
                <Pressable
                  onPress={() => setAmbModalOpen(true)}
                  className="px-3 py-1.5 rounded-xl bg-info"
                >
                  <Text className="text-xs font-bold text-white">+ Add Unit</Text>
                </Pressable>
              </View>
              <TextInput
                value={fleetSearch}
                onChangeText={setFleetSearch}
                placeholder="Search vehicle or driver..."
                placeholderTextColor="#94A3B8"
                className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs text-slate-900"
              />
              <View className="flex-row flex-wrap gap-1.5">
                {['ALL', 'ALS', 'BLS', 'ICU', 'Maternity'].map((t) => (
                  <Pressable
                    key={t}
                    onPress={() => setFleetTypeFilter(t)}
                    className={`px-2.5 py-1 rounded-full ${
                      fleetTypeFilter === t ? 'bg-info' : 'bg-slate-100 border border-slate-200'
                    }`}
                  >
                    <Text
                      className={`text-[10px] font-bold ${
                        fleetTypeFilter === t ? 'text-white' : 'text-slate-600'
                      }`}
                    >
                      {t}
                    </Text>
                  </Pressable>
                ))}
              </View>
              {filteredAmbulances.length === 0 ? (
                <Text className="text-xs text-slate-500">No matching ambulances.</Text>
              ) : (
                filteredAmbulances.map((amb) => {
                  const gpsStatus = getFleetGpsStatus({
                    isActive: amb.is_active,
                    isSimulated: amb.is_simulated,
                    driverAvailability: amb.driver_availability,
                    operationalStatus: amb.status,
                    lastLocationAt: amb.last_location_at,
                  });
                  return (
                  <View
                    key={amb.id}
                    className="rounded-2xl bg-slate-100 border border-slate-200 p-3 flex-row items-center justify-between"
                  >
                    <View className="flex-1 pr-2">
                      <View className="flex-row items-center gap-2 flex-wrap">
                        <Text className="text-sm font-bold text-[#172033]">
                          {amb.vehicle_number} ({amb.vehicle_type})
                        </Text>
                        {amb.is_simulated ? <SimulatedBadge /> : null}
                        {gpsStatus.label ? (
                          <View
                            className={`px-2 py-0.5 rounded-full border ${
                              gpsStatus.kind === 'live'
                                ? 'bg-emerald-50 border-emerald-200'
                                : gpsStatus.kind === 'idle_demo'
                                  ? 'bg-indigo-50 border-indigo-200'
                                  : 'bg-amber-50 border-amber-200'
                            }`}
                          >
                            <Text
                              className={`text-[10px] font-bold ${
                                gpsStatus.kind === 'live'
                                  ? 'text-emerald-700'
                                  : gpsStatus.kind === 'idle_demo'
                                    ? 'text-indigo-700'
                                    : 'text-amber-700'
                              }`}
                            >
                              {gpsStatus.label}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <Text className="text-xs text-slate-600 mt-0.5">
                        {amb.driver_name} • {amb.status} • {amb.driver_availability}
                      </Text>
                      <Text className="text-[10px] text-slate-500 mt-0.5">
                        {amb.lat.toFixed(4)}, {amb.lng.toFixed(4)} •{' '}
                        {amb.last_location_at
                          ? new Date(amb.last_location_at).toLocaleTimeString()
                          : 'No GPS timestamp'}
                      </Text>
                    </View>
                    <View className="flex-row flex-wrap items-center justify-end gap-1.5">
                      <AppButton
                        label="Details"
                        variant="outline"
                        size="sm"
                        fullWidth={false}
                        onPress={() => setDetailAmbId(amb.id)}
                      />
                      <AppButton
                        label="Assign"
                        variant="info"
                        size="sm"
                        fullWidth={false}
                        onPress={() => setAssignAmbId(amb.id)}
                      />
                      <AppButton
                        label={amb.is_active ? 'Active' : 'Disabled'}
                        variant={amb.is_active ? 'success' : 'secondary'}
                        size="sm"
                        fullWidth={false}
                        onPress={() =>
                          Alert.alert(
                            amb.is_active ? 'Deactivate Unit' : 'Activate Unit',
                            `Confirm ${amb.is_active ? 'deactivating' : 'activating'} ${amb.vehicle_number}?`,
                            [
                              { text: 'Cancel', style: 'cancel' },
                              {
                                text: 'Confirm',
                                onPress: () =>
                                  void toggleAmbulanceActive(amb.id, !amb.is_active)
                                    .then(() => {
                                      setActionMsg(
                                        `${amb.vehicle_number} ${!amb.is_active ? 'activated' : 'deactivated'}.`
                                      );
                                      return loadOverview(true);
                                    })
                                    .catch((err: unknown) => {
                                      setError(
                                        err instanceof Error
                                          ? err.message
                                          : 'Unable to update ambulance status.'
                                      );
                                    }),
                              },
                            ]
                          )
                        }
                      />
                      {amb.is_simulated ? (
                        <AppButton
                          label="Reset Base"
                          variant="outline"
                          size="sm"
                          fullWidth={false}
                          onPress={() =>
                            Alert.alert(
                              'Reset to Base Location',
                              `Reset ${amb.vehicle_number} to its default base chowk?`,
                              [
                                { text: 'Cancel', style: 'cancel' },
                                {
                                  text: 'Reset',
                                  onPress: () =>
                                    void adminResetSimulatedAmbulance(amb.id)
                                      .then(() => {
                                        Alert.alert('Reset Complete', `${amb.vehicle_number} returned to base location.`);
                                        return loadOverview(true);
                                      })
                                      .catch((err: unknown) => {
                                        Alert.alert(
                                          'Reset Failed',
                                          err instanceof Error ? err.message : 'Unable to reset ambulance.'
                                        );
                                      }),
                                },
                              ]
                            )
                          }
                        />
                      ) : null}
                      <AppButton
                        label="Edit"
                        variant="outline"
                        size="sm"
                        fullWidth={false}
                        onPress={() => {
                          setEditAmbId(amb.id);
                          setEditVehNum(amb.vehicle_number);
                          setEditVehType(
                            amb.vehicle_type === 'ALS' || amb.vehicle_type === 'ICU' ? amb.vehicle_type : 'BLS'
                          );
                          setEditVehLat(String(amb.lat));
                          setEditVehLng(String(amb.lng));
                        }}
                      />
                    </View>
                  </View>
                  );
                })
              )}
            </View>
          </View>
        ) : null}

        {tab === 'drivers' ? (
          <View className="gap-4">
            <View className="flex-row flex-wrap gap-3">
              {[
                { label: 'Total Drivers', value: String(drivers.length) },
                { label: 'Online', value: String(onlineDriversCount) },
                {
                  label: 'Offline',
                  value: String(Math.max(0, drivers.length - onlineDriversCount)),
                },
                {
                  label: 'Unassigned',
                  value: String(
                    drivers.filter((d) => !ambulances.some((a) => a.driver_id === d.id)).length
                  ),
                },
              ].map((stat) => (
                <View
                  key={stat.label}
                  className="w-[48%] bg-white rounded-2xl p-4 border border-slate-200"
                >
                  <Text className="text-[11px] font-semibold text-slate-500">{stat.label}</Text>
                  <Text className="text-2xl font-heading font-extrabold text-slate-900 mt-1">
                    {stat.value}
                  </Text>
                </View>
              ))}
            </View>

            <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-3">
              <View className="flex-row items-center justify-between">
                <Text className="text-base font-heading font-bold text-[#172033]">
                  Driver Directory ({filteredDrivers.length})
                </Text>
                <AppButton
                  label="+ Provision"
                  variant="info"
                  size="sm"
                  fullWidth={false}
                  onPress={() => setDrvModalOpen(true)}
                />
              </View>
              <TextInput
                value={driverSearch}
                onChangeText={setDriverSearch}
                placeholder="Search driver name or phone..."
                placeholderTextColor="#94A3B8"
                className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs text-slate-900"
              />
              <View className="flex-row flex-wrap gap-2">
                {(['ALL', 'ONLINE', 'OFFLINE', 'UNASSIGNED'] as const).map((status) => {
                  const active = driverStatusFilter === status;
                  return (
                    <Pressable
                      key={status}
                      onPress={() => setDriverStatusFilter(status)}
                      className={`px-3 py-1.5 rounded-full border ${
                        active ? 'bg-info border-info' : 'bg-slate-100 border-slate-200'
                      }`}
                    >
                      <Text
                        className={`text-[11px] font-semibold ${
                          active ? 'text-white' : 'text-slate-700'
                        }`}
                      >
                        {status === 'ALL' ? 'All' : status.charAt(0) + status.slice(1).toLowerCase()}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              {filteredDrivers.length === 0 ? (
                <Text className="text-xs text-slate-500">
                  No driver accounts found.
                </Text>
              ) : (
                filteredDrivers.map((drv) => {
                  const linked = ambulances.find((a) => a.driver_id === drv.id);
                  return (
                    <View
                      key={drv.id}
                      className="rounded-2xl bg-slate-100 border border-slate-200 p-3 flex-row items-center justify-between"
                    >
                      <View className="flex-1 pr-2">
                        <Text className="text-xs font-bold text-[#172033]">
                          {drv.full_name} {drv.phone ? `• ${drv.phone}` : ''}
                        </Text>
                        <Text className="text-[10px] text-[#64748B] mt-0.5">
                          ID: {drv.id.slice(0, 8)}
                        </Text>
                        <Text className="text-[11px] text-slate-600 mt-0.5">
                          {linked
                            ? `${linked.vehicle_number} (${linked.vehicle_type}) • ${linked.driver_availability} • ${linked.status}`
                            : 'No ambulance linked'}
                        </Text>
                        {linked?.last_location_at ? (
                          <Text className="text-[10px] text-slate-500 mt-0.5">
                            GPS: {linked.lat.toFixed(4)}, {linked.lng.toFixed(4)} • {new Date(linked.last_location_at).toLocaleTimeString()}
                          </Text>
                        ) : null}
                      </View>
                      {linked ? (
                        <View className="flex-row items-center gap-1.5">
                          <AppButton
                            label={linked.driver_availability === 'online' ? 'Online' : 'Offline'}
                            variant={linked.driver_availability === 'online' ? 'success' : 'secondary'}
                            size="sm"
                            fullWidth={false}
                            onPress={() => {
                              const nextAvail =
                                linked.driver_availability === 'online' ? 'offline' : 'online';
                              void adminSetDriverAvailability(linked.id, nextAvail)
                                .then(() => {
                                  setActionMsg(
                                    `${drv.full_name} set ${nextAvail}.`
                                  );
                                  return loadOverview(true);
                                })
                                .catch((err) =>
                                  setError(
                                    err instanceof Error
                                      ? err.message
                                      : 'Unable to update driver availability.'
                                  )
                                );
                            }}
                          />
                          <AppButton
                            label="Track"
                            variant="outline"
                            size="sm"
                            fullWidth={false}
                            onPress={() => {
                              setSelectedMapEntity({ kind: 'driver', id: linked.id });
                              setTab('map');
                            }}
                          />
                          <AppButton
                            label="Manage"
                            variant="info"
                            size="sm"
                            fullWidth={false}
                            onPress={() => setDetailDriverId(drv.id)}
                          />
                        </View>
                      ) : (
                        <AppButton
                          label="Assign Ambulance"
                          variant="success"
                          size="sm"
                          fullWidth={false}
                          onPress={() => setAssignDrvId(drv.id)}
                        />
                      )}
                    </View>
                  );
                })
              )}
            </View>
          </View>
        ) : null}

        {tab === 'requests' ? (
          <View className="gap-4">
            <View className="flex-row flex-wrap gap-2">
              {[
                { label: 'Total', value: requests.length },
                { label: 'Requested', value: searchingCount },
                { label: 'Assigned', value: assignedCount },
                { label: 'En Route', value: enRouteCount },
                { label: 'Arrived', value: arrivedCount },
                { label: 'In Transit', value: inTransitCount },
                { label: 'Completed', value: completedCount },
                { label: 'Cancelled', value: cancelledCount },
              ].map((stat) => (
                <View
                  key={stat.label}
                  className="w-[23%] bg-white rounded-2xl p-2.5 border border-slate-200"
                >
                  <Text className="text-[10px] font-semibold text-slate-500" numberOfLines={1}>
                    {stat.label}
                  </Text>
                  <Text className="text-base font-heading font-extrabold text-slate-900 mt-0.5">
                    {stat.value}
                  </Text>
                </View>
              ))}
            </View>

            <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-3">
              <View className="flex-row items-center justify-between">
                <Text className="text-base font-heading font-bold text-[#172033]">
                  Requests ({filteredRequests.length})
                </Text>
                <View className="flex-row gap-1.5">
                  {(['all', 'active', 'closed'] as const).map((f) => (
                    <Pressable
                      key={f}
                      onPress={() => setRequestFilter(f)}
                      className={`px-2.5 py-1 rounded-full ${
                        requestFilter === f ? 'bg-info' : 'bg-slate-100 border border-slate-200'
                      }`}
                    >
                      <Text
                        className={`text-[10px] font-bold uppercase ${
                          requestFilter === f ? 'text-white' : 'text-slate-600'
                        }`}
                      >
                        {f}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
              <TextInput
                value={requestSearch}
                onChangeText={setRequestSearch}
                placeholder="Search ID, emergency type, or hospital..."
                placeholderTextColor="#94A3B8"
                className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs text-slate-900"
              />
              {filteredRequests.length === 0 ? (
                <Text className="text-xs text-slate-500">No matching requests.</Text>
              ) : (
                filteredRequests.map((req) => {
                  const amb = ambulances.find((a) => a.id === req.ambulance_id);
                  return (
                    <View
                      key={req.id}
                      className="rounded-2xl bg-slate-100 border border-slate-200 p-3 flex-row items-center justify-between"
                    >
                      <View className="flex-1 pr-2">
                        <View className="flex-row items-center gap-2 flex-wrap">
                          <Text className="text-xs font-bold text-slate-900 uppercase">
                            #{req.id.slice(0, 8)} • {req.emergency_type} • {req.status.replace('_', ' ')}
                          </Text>
                          {req.is_simulated ? <SimulatedBadge /> : null}
                        </View>
                        <Text className="text-[11px] text-slate-600 mt-0.5">
                          {amb ? `${amb.vehicle_number} (${amb.driver_name})` : 'Unassigned'} •{' '}
                          {req.hospital_name ?? `${req.pickup_lat.toFixed(4)}, ${req.pickup_lng.toFixed(4)}`}
                        </Text>
                        <Text className="text-[10px] text-slate-500 mt-0.5">
                          {new Date(req.requested_at).toLocaleString()}
                        </Text>
                      </View>
                      <View className="flex-row items-center gap-2">
                        {['requested', 'assigned', 'en_route'].includes(req.status) ? (
                          <AppButton
                            label="Cancel"
                            variant="destructive"
                            size="sm"
                            fullWidth={false}
                            onPress={() => handleCancelRequest(req.id)}
                          />
                        ) : null}
                        {['requested', 'no_ambulance'].includes(req.status) ? (
                          <AppButton
                            label="Retry"
                            variant="info"
                            size="sm"
                            fullWidth={false}
                            onPress={() =>
                              void adminRetryDispatch(req.id)
                                .then(() => {
                                  setActionMsg('Dispatch retried.');
                                  return loadOverview(true);
                                })
                                .catch((err) =>
                                  setError(err instanceof Error ? err.message : 'Retry failed.')
                                )
                            }
                          />
                    ) : null}
                  </View>
                </View>
                  );
                })
              )}
            </View>
          </View>
        ) : null}

        {tab === 'map' ? (
          <View className="gap-4">
            <View className="flex-row items-center justify-between px-1">
              <View>
                <Text className="text-lg font-heading font-extrabold text-[#172033]">
                  Live Operations Map
                </Text>
                <Text className="text-xs text-slate-500">
                  Real-time fleet, hospital, and active pickup positions
                </Text>
              </View>
              <AppButton
                label={refreshing ? 'Refreshing...' : 'Refresh'}
                variant="info"
                size="sm"
                fullWidth={false}
                loading={refreshing}
                onPress={() => void loadOverview(true)}
              />
            </View>

            <View className="bg-white rounded-3xl overflow-hidden border border-slate-200 h-[360px]">
              {(() => {
                const validAmb = ambulances.filter(
                  (a) => typeof a.lat === 'number' && typeof a.lng === 'number'
                );
                const validHosp = hospitals.filter(
                  (h) => typeof h.lat === 'number' && typeof h.lng === 'number'
                );
                const validReq = requests.filter(
                  (r) =>
                    ['requested', 'assigned', 'en_route', 'arrived', 'in_transit'].includes(
                      r.status
                    ) &&
                    typeof r.pickup_lat === 'number' &&
                    typeof r.pickup_lng === 'number'
                );
                const allLngs = [
                  ...validAmb.map((a) => a.lng),
                  ...validHosp.map((h) => h.lng),
                  ...validReq.map((r) => r.pickup_lng),
                ];
                const allLats = [
                  ...validAmb.map((a) => a.lat),
                  ...validHosp.map((h) => h.lat),
                  ...validReq.map((r) => r.pickup_lat),
                ];
                if (allLngs.length === 0 || allLats.length === 0) {
                  return (
                    <View className="flex-1 items-center justify-center p-6">
                      <Text className="text-xs font-semibold text-slate-500 text-center">
                        No valid GPS coordinates available to display on the map.
                      </Text>
                    </View>
                  );
                }
                const minLng = Math.min(...allLngs);
                const maxLng = Math.max(...allLngs);
                const minLat = Math.min(...allLats);
                const maxLat = Math.max(...allLats);
                const centerLng = (minLng + maxLng) / 2;
                const centerLat = (minLat + maxLat) / 2;
                const hasMultiple = allLngs.length > 1 && (maxLng > minLng || maxLat > minLat);
                if (selectedMapEntity?.kind === 'driver') {
                  const trackedAmb = ambulances.find((a) => a.id === selectedMapEntity.id);
                  const trackedReq = trackedAmb
                    ? requests.find(
                        (r) =>
                          r.ambulance_id === trackedAmb.id &&
                          ['assigned', 'en_route', 'arrived', 'in_transit'].includes(r.status)
                      )
                    : undefined;
                  return (
                    <TripMap
                      ambulance={
                        trackedAmb ? { lat: trackedAmb.lat, lng: trackedAmb.lng } : null
                      }
                      pickup={
                        trackedReq
                          ? { lat: trackedReq.pickup_lat, lng: trackedReq.pickup_lng }
                          : null
                      }
                      hospital={
                        trackedReq &&
                        trackedReq.hospital_lat != null &&
                        trackedReq.hospital_lng != null
                          ? { lat: trackedReq.hospital_lat, lng: trackedReq.hospital_lng }
                          : null
                      }
                      status={trackedReq?.status ?? null}
                      routeCoords={adminTrackedRoute?.route_points ?? null}
                    />
                  );
                }
                if (Platform.OS === 'web' || !MapLibre) {
                  return (
                    <View className="flex-1 items-center justify-center p-6 gap-2 bg-white">
                      <Text className="text-sm font-heading font-bold text-[#172033]">
                        Live Operations Coordinates (Web)
                      </Text>
                      <Text className="text-xs text-slate-600 text-center">
                        {validAmb.length} ambulances • {validHosp.length} hospitals • {validReq.length} active pickups
                      </Text>
                      <Text className="text-[11px] text-slate-500 text-center">
                        Select any driver below to inspect live coordinates and freshness.
                      </Text>
                    </View>
                  );
                }
                const { Map, Camera, GeoJSONSource, Layer } = MapLibre;
                return (
                  <Map
                    style={{ flex: 1 }}
                    mapStyle="https://tiles.openfreemap.org/styles/liberty"
                  >
                    <Camera
                      initialViewState={
                        hasMultiple
                          ? {
                              bounds: [minLng, minLat, maxLng, maxLat],
                              padding: { top: 48, right: 48, bottom: 48, left: 48 },
                            }
                          : {
                              center: [centerLng, centerLat],
                              zoom: 14,
                            }
                      }
                    />
                    <GeoJSONSource
                      id="admin-fleet-source"
                      data={fleetGeoJson}
                      onPress={(e: { nativeEvent?: unknown }) => {
                        const ne = e.nativeEvent as unknown as {
                          features?: Array<{ properties?: { id?: string } }>;
                        };
                        const id = ne?.features?.[0]?.properties?.id;
                        if (id) setSelectedMapEntity({ kind: 'driver', id });
                      }}
                    >
                      <Layer
                        id="admin-fleet-layer"
                        type="circle"
                        paint={{
                          'circle-radius': 9,
                          'circle-color': '#E11D48',
                          'circle-stroke-width': 2.5,
                          'circle-stroke-color': '#FFFFFF',
                        }}
                      />
                    </GeoJSONSource>

                    <GeoJSONSource
                      id="admin-hospitals-source"
                      onPress={(e: { nativeEvent?: unknown }) => {
                        const ne = e.nativeEvent as unknown as {
                          features?: Array<{ properties?: { id?: string } }>;
                        };
                        const id = ne?.features?.[0]?.properties?.id;
                        if (id) setSelectedMapEntity({ kind: 'hospital', id });
                      }}
                      data={{
                        type: 'FeatureCollection',
                        features: validHosp.map((h) => ({
                          type: 'Feature',
                          properties: { id: h.id, name: h.name },
                          geometry: { type: 'Point', coordinates: [h.lng, h.lat] },
                        })),
                      }}
                    >
                      <Layer
                        id="admin-hospitals-layer"
                        type="circle"
                        paint={{
                          'circle-radius': 8,
                          'circle-color': '#2563EB',
                          'circle-stroke-width': 2.5,
                          'circle-stroke-color': '#FFFFFF',
                        }}
                      />
                    </GeoJSONSource>

                    <GeoJSONSource
                      id="admin-pickups-source"
                      onPress={(e: { nativeEvent?: unknown }) => {
                        const ne = e.nativeEvent as unknown as {
                          features?: Array<{ properties?: { id?: string } }>;
                        };
                        const id = ne?.features?.[0]?.properties?.id;
                        if (id) setSelectedMapEntity({ kind: 'patient', id });
                      }}
                      data={{
                        type: 'FeatureCollection',
                        features: validReq.map((r) => ({
                          type: 'Feature',
                          properties: { id: r.id, status: r.status },
                          geometry: {
                            type: 'Point',
                            coordinates: [r.pickup_lng, r.pickup_lat],
                          },
                        })),
                      }}
                    >
                      <Layer
                        id="admin-pickups-layer"
                        type="circle"
                        paint={{
                          'circle-radius': 8,
                          'circle-color': '#16A34A',
                          'circle-stroke-width': 2.5,
                          'circle-stroke-color': '#FFFFFF',
                        }}
                      />
                    </GeoJSONSource>
                  </Map>
                );
              })()}
            </View>

            {selectedMapEntity ? (
              <View className="bg-white rounded-3xl p-4 border border-slate-200 gap-2">
                <View className="flex-row items-center justify-between">
                  <Text className="text-xs font-bold uppercase tracking-wider text-info">
                    {selectedMapEntity.kind === 'driver'
                      ? 'Ambulance & Driver'
                      : selectedMapEntity.kind === 'hospital'
                        ? 'Hospital Details'
                        : 'Active Pickup Request'}
                  </Text>
                  <AppButton
                    label="Close"
                    variant="outline"
                    size="sm"
                    fullWidth={false}
                    onPress={() => setSelectedMapEntity(null)}
                  />
                </View>

                {selectedMapEntity.kind === 'driver' ? (() => {
                  const amb = ambulances.find((a) => a.id === selectedMapEntity.id);
                  if (!amb) return <Text className="text-xs text-slate-500">Record unavailable.</Text>;
                  const ageMs = amb.last_location_at
                    ? Date.now() - new Date(amb.last_location_at).getTime()
                    : Infinity;
                  const freshness =
                    amb.driver_availability !== 'online'
                      ? 'Offline'
                      : ageMs <= 60_000
                        ? 'Live'
                        : 'Stale';
                  return (
                    <View className="gap-1">
                      <Text className="text-sm font-extrabold text-[#172033]">
                        {amb.vehicle_number} • {amb.driver_name}
                      </Text>
                      <Text className="text-xs text-slate-600">
                        Availability: {amb.driver_availability} • Freshness: {freshness}
                      </Text>
                      <Text className="text-[11px] text-slate-500">
                        Last update:{' '}
                        {amb.last_location_at
                          ? new Date(amb.last_location_at).toLocaleTimeString()
                          : 'Unavailable'}
                      </Text>
                    </View>
                  );
                })() : selectedMapEntity.kind === 'hospital' ? (() => {
                  const hosp = hospitals.find((h) => h.id === selectedMapEntity.id);
                  if (!hosp) return <Text className="text-xs text-slate-500">Record unavailable.</Text>;
                  return (
                    <View className="gap-1">
                      <Text className="text-sm font-extrabold text-slate-900">{hosp.name}</Text>
                      <Text className="text-xs text-slate-600">
                        Verification: {hosp.verification_status}
                      </Text>
                      <Text className="text-[11px] text-slate-500">
                        Capabilities: {hosp.capabilities.join(', ') || 'None listed'}
                      </Text>
                    </View>
                  );
                })() : (() => {
                  const req = requests.find((r) => r.id === selectedMapEntity.id);
                  if (!req) return <Text className="text-xs text-slate-500">Record unavailable.</Text>;
                  return (
                    <View className="gap-1">
                      <Text className="text-sm font-extrabold text-slate-900 uppercase">
                        {req.emergency_type} • {req.status.replace('_', ' ')}
                      </Text>
                      <Text className="text-xs text-slate-600">
                        Ref: {req.id.slice(0, 8)}
                      </Text>
                      <Text className="text-[11px] text-slate-500">
                        Pickup: {req.pickup_lat.toFixed(4)}, {req.pickup_lng.toFixed(4)}
                      </Text>
                    </View>
                  );
                })()}
              </View>
            ) : null}

            <View className="flex-row items-center justify-around bg-white rounded-2xl py-2.5 px-3 border border-slate-200">
              <View className="flex-row items-center gap-1.5">
                <View className="w-3 h-3 rounded-full bg-emergency" />
                <Text className="text-[11px] font-semibold text-slate-600">
                  Drivers ({ambulances.length})
                </Text>
              </View>
              <View className="flex-row items-center gap-1.5">
                <View className="w-3 h-3 rounded-full bg-info" />
                <Text className="text-[11px] font-semibold text-slate-600">
                  Hospitals ({hospitals.length})
                </Text>
              </View>
              <View className="flex-row items-center gap-1.5">
                <View className="w-3 h-3 rounded-full bg-emerald-500" />
                <Text className="text-[11px] font-semibold text-slate-600">
                  Active Pickups ({activeCount})
                </Text>
              </View>
            </View>

            <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-2.5">
              <Text className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Driver Location Freshness
              </Text>
              {ambulances.length === 0 ? (
                <Text className="text-xs text-slate-500">No ambulances registered.</Text>
              ) : (
                ambulances.map((amb) => {
                  const hasCoords = typeof amb.lat === 'number' && typeof amb.lng === 'number';
                  const ageMs = amb.last_location_at
                    ? Date.now() - new Date(amb.last_location_at).getTime()
                    : Infinity;
                  const freshness =
                    amb.driver_availability !== 'online'
                      ? 'Offline'
                      : !hasCoords
                        ? 'Location unavailable'
                        : ageMs <= 60_000
                          ? 'Live'
                          : 'Stale';
                  return (
                    <Pressable
                      key={amb.id}
                      onPress={() => setSelectedMapEntity({ kind: 'driver', id: amb.id })}
                      className="rounded-2xl bg-slate-100 border border-slate-200 p-3 flex-row items-center justify-between active:bg-slate-100"
                    >
                      <View className="flex-1 pr-2">
                        <Text className="text-xs font-bold text-[#172033]">
                          {amb.vehicle_number} • {amb.driver_name}
                        </Text>
                        <Text className="text-[11px] text-slate-500 mt-0.5">
                          {hasCoords
                            ? `${amb.lat.toFixed(4)}, ${amb.lng.toFixed(4)}`
                            : 'Location unavailable'}
                        </Text>
                      </View>
                      <Text
                        className={`text-[11px] font-bold ${
                          freshness === 'Live'
                            ? 'text-emerald-700'
                            : freshness === 'Stale'
                              ? 'text-amber-600'
                              : 'text-slate-500'
                        }`}
                      >
                        {freshness}
                      </Text>
                    </Pressable>
                  );
                })
              )}
            </View>
          </View>
        ) : null}

        {tab === 'analytics' ? (
          <View className="gap-4">
            <View className="flex-row flex-wrap gap-3">
              {[
                { label: 'Total Requests', value: String(requests.length) },
                { label: 'Completed', value: String(completedCount) },
                { label: 'Cancelled', value: String(cancelledCount) },
                { label: 'Active Now', value: String(activeCount) },
              ].map((stat) => (
                <View
                  key={stat.label}
                  className="w-[48%] bg-white rounded-2xl p-4 border border-slate-200"
                >
                  <Text className="text-[11px] font-semibold text-slate-500">{stat.label}</Text>
                  <Text className="text-2xl font-heading font-extrabold text-slate-900 mt-1">
                    {stat.value}
                  </Text>
                </View>
              ))}
            </View>

            <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-3">
              <View>
                <Text className="text-base font-heading font-bold text-[#172033]">
                  Requests by Emergency Type
                </Text>
                <Text className="text-[11px] text-slate-500 mt-0.5">
                  Includes both simulated and non-simulated request history.
                </Text>
              </View>
              {loading ? (
                <Text className="text-xs text-slate-500">Loading analytics...</Text>
              ) : requests.length === 0 ? (
                <Text className="text-xs text-slate-500">No requests recorded yet.</Text>
              ) : (
                (['general', 'cardiac', 'trauma', 'maternity', 'stroke', 'breathing'] as const).map((cat) => {
                  const count = requests.filter((r) => r.emergency_type === cat).length;
                  const pct = requests.length > 0 ? Math.round((count / requests.length) * 100) : 0;
                  return (
                    <View key={cat} className="gap-1 py-1.5 border-b border-slate-100">
                      <View className="flex-row items-center justify-between">
                        <Text className="text-xs font-semibold uppercase text-slate-600">{cat}</Text>
                        <Text className="text-xs font-bold text-slate-900">
                          {count} ({pct}%)
                        </Text>
                      </View>
                      <View className="h-2 rounded-full bg-slate-100 overflow-hidden">
                        <View
                          style={{ width: `${pct}%` }}
                          className="h-2 rounded-full bg-info"
                        />
                      </View>
                    </View>
                  );
                })
              )}
            </View>

            <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-3">
              <Text className="text-base font-heading font-bold text-[#172033]">
                Status Distribution
              </Text>
              {loading ? (
                <Text className="text-xs text-slate-500">Loading status distribution...</Text>
              ) : requests.length === 0 ? (
                <Text className="text-xs text-slate-500">No requests recorded yet.</Text>
              ) : (
                [
                  { label: 'Requested', count: searchingCount },
                  { label: 'Assigned', count: assignedCount },
                  { label: 'En Route', count: enRouteCount },
                  { label: 'Arrived', count: arrivedCount },
                  { label: 'In Transit', count: inTransitCount },
                  { label: 'Completed', count: completedCount },
                  { label: 'Cancelled', count: cancelledCount },
                ].map((row) => {
                  const pct = requests.length > 0 ? Math.round((row.count / requests.length) * 100) : 0;
                  return (
                    <View key={row.label} className="gap-1 py-1 border-b border-slate-100">
                      <View className="flex-row items-center justify-between">
                        <Text className="text-xs font-medium text-slate-600">{row.label}</Text>
                        <Text className="text-xs font-bold text-slate-900">
                          {row.count} ({pct}%)
                        </Text>
                      </View>
                      <View className="h-2 rounded-full bg-slate-100 overflow-hidden">
                        <View
                          style={{ width: `${pct}%` }}
                          className="h-2 rounded-full bg-available"
                        />
                      </View>
                    </View>
                  );
                })
              )}
            </View>
          </View>
        ) : null}

        {tab === 'audit' ? (() => {
          const actionTypes = Array.from(new Set(auditLogs.map((l) => l.action)));
          const q = auditSearch.trim().toLowerCase();
          const filteredAuditLogs = auditLogs.filter((log) => {
            if (auditActionFilter !== 'ALL' && log.action !== auditActionFilter) return false;
            if (!q) return true;
            return (
              log.action.toLowerCase().includes(q) ||
              log.target_type.toLowerCase().includes(q) ||
              (log.target_id ?? '').toLowerCase().includes(q) ||
              (log.admin_id ?? '').toLowerCase().includes(q)
            );
          });
          return (
            <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-3">
              <Text className="text-base font-heading font-bold text-[#172033]">
                Admin Audit Logs ({filteredAuditLogs.length})
              </Text>
              <Text className="text-[11px] text-slate-500">
                Read-only record of authorized administrative actions
              </Text>
              <TextInput
                value={auditSearch}
                onChangeText={setAuditSearch}
                placeholder="Search action, target, or actor ID..."
                placeholderTextColor="#94A3B8"
                className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs text-slate-900"
              />
              {actionTypes.length > 0 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {(['ALL', ...actionTypes] as const).map((act) => {
                    const active = auditActionFilter === act;
                    return (
                      <Pressable
                        key={act}
                        onPress={() => setAuditActionFilter(act)}
                        className={`px-3 py-1.5 rounded-full border ${
                          active ? 'bg-info border-info' : 'bg-slate-100 border-slate-200'
                        }`}
                      >
                        <Text className={`text-[10px] font-semibold ${active ? 'text-white' : 'text-slate-700'}`}>
                          {act}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              ) : null}
              {loading ? (
                <Text className="text-xs text-slate-500 mt-1">Loading audit logs...</Text>
              ) : filteredAuditLogs.length === 0 ? (
                <Text className="text-xs text-slate-500 mt-1">No matching audit entries.</Text>
              ) : (
                filteredAuditLogs.map((log) => (
                  <View
                    key={log.id}
                    className="rounded-2xl bg-slate-100 border border-slate-200 p-3 gap-0.5"
                  >
                    <Text className="text-xs font-bold text-[#172033]">
                      {log.action} • {log.target_type}
                    </Text>
                    <Text className="text-[10px] text-slate-600">
                      Target: {log.target_id ? log.target_id.slice(0, 8) : '—'} • Actor:{' '}
                      {log.admin_id ? log.admin_id.slice(0, 8) : '—'}
                    </Text>
                    <Text className="text-[10px] text-slate-500">
                      {new Date(log.created_at).toLocaleString()}
                    </Text>
                  </View>
                ))
              )}
            </View>
          );
        })() : null}

        {tab === 'hospitals' ? (
          <View className="gap-4">
            <View className="flex-row flex-wrap gap-3">
              {[
                { label: 'Total Hospitals', value: String(hospitals.length) },
                { label: 'Verified', value: String(verifiedHospitalsCount) },
                {
                  label: 'Pending Verification',
                  value: String(
                    hospitals.filter((h) => h.verification_status !== 'verified').length
                  ),
                },
                {
                  label: 'Inactive',
                  value: String(hospitals.filter((h) => !h.is_active).length),
                },
              ].map((stat) => (
                <View
                  key={stat.label}
                  className="w-[48%] bg-white rounded-2xl p-4 border border-slate-200"
                >
                  <Text className="text-[11px] font-semibold text-slate-500">{stat.label}</Text>
                  <Text className="text-2xl font-heading font-extrabold text-slate-900 mt-1">
                    {stat.value}
                  </Text>
                </View>
              ))}
            </View>

            <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-3">
              <View className="flex-row items-center justify-between">
                <Text className="text-base font-heading font-bold text-[#172033]">
                  Hospitals ({filteredHospitals.length})
                </Text>
                <AppButton
                  label="+ Add Hospital"
                  variant="info"
                  size="sm"
                  fullWidth={false}
                  onPress={() => setHospModalOpen(true)}
                />
              </View>
              <TextInput
                value={hospitalSearch}
                onChangeText={setHospitalSearch}
                placeholder="Search hospital name or address..."
                placeholderTextColor="#94A3B8"
                className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs text-slate-900"
              />
              <View className="flex-row flex-wrap gap-1.5">
                {['all', 'cardiac', 'trauma', 'maternity', 'general'].map((c) => (
                  <Pressable
                    key={c}
                    onPress={() => setHospitalCapFilter(c)}
                    className={`px-2.5 py-1 rounded-full ${
                      hospitalCapFilter === c ? 'bg-info' : 'bg-slate-100 border border-slate-200'
                    }`}
                  >
                    <Text
                      className={`text-[10px] font-bold uppercase ${
                        hospitalCapFilter === c ? 'text-white' : 'text-slate-600'
                      }`}
                    >
                      {c}
                    </Text>
                  </Pressable>
                ))}
              </View>
              {filteredHospitals.length === 0 ? (
                <Text className="text-xs text-slate-500">No matching hospitals.</Text>
              ) : (
                filteredHospitals.map((h) => (
                  <View
                    key={h.id}
                    className="rounded-2xl bg-slate-100 border border-slate-200 p-3 flex-row items-center justify-between"
                  >
                    <View className="flex-1 pr-2">
                      <Text className="text-xs font-bold text-slate-900">{h.name}</Text>
                      <Text className="text-[11px] text-slate-600 mt-0.5">
                        {h.branch_address}
                      </Text>
                      <Text className="text-[10px] text-slate-500 mt-0.5">
                        {h.verification_status} • {h.capabilities.join(', ')} •{' '}
                        {h.lat.toFixed(4)}, {h.lng.toFixed(4)}
                      </Text>
                    </View>
                    <View className="flex-row flex-wrap items-center justify-end gap-1.5">
                      <AppButton
                        label={h.verification_status === 'verified' ? 'Verified' : 'Verify'}
                        variant={h.verification_status === 'verified' ? 'info' : 'outline'}
                        size="sm"
                        fullWidth={false}
                        onPress={() =>
                          Alert.alert(
                            'Hospital Verification',
                            `Set ${h.name} to ${h.verification_status === 'verified' ? 'pending_verification' : 'verified'}?`,
                            [
                              { text: 'Cancel', style: 'cancel' },
                              {
                                text: 'Confirm',
                                onPress: () =>
                                  void toggleHospitalVerification(
                                    h.id,
                                    h.verification_status === 'verified'
                                      ? 'pending_verification'
                                      : 'verified'
                                  ).then(() => loadOverview(true)),
                              },
                            ]
                          )
                        }
                      />
                      <AppButton
                        label={h.is_active ? 'Active' : 'Disabled'}
                        variant={h.is_active ? 'success' : 'secondary'}
                        size="sm"
                        fullWidth={false}
                        onPress={() =>
                          Alert.alert(
                            h.is_active ? 'Deactivate Hospital' : 'Activate Hospital',
                            `Confirm ${h.is_active ? 'deactivating' : 'activating'} ${h.name}?`,
                            [
                              { text: 'Cancel', style: 'cancel' },
                              {
                                text: 'Confirm',
                                onPress: () =>
                                  void toggleHospitalActive(h.id, !h.is_active).then(() =>
                                    loadOverview(true)
                                  ),
                              },
                            ]
                          )
                        }
                      />
                      <AppButton
                        label="Edit"
                        variant="outline"
                        size="sm"
                        fullWidth={false}
                        onPress={() => {
                          setEditHospId(h.id);
                          setEditHospName(h.name);
                          setEditHospAddr(h.branch_address);
                          setEditHospLat(String(h.lat));
                          setEditHospLng(String(h.lng));
                          setEditHospCaps(Array.isArray(h.capabilities) ? h.capabilities : []);
                        }}
                      />
                    </View>
                  </View>
                ))
              )}
            </View>
          </View>
        ) : null}
      </ScrollView>

      {/* Add Ambulance Modal */}
      <Modal visible={ambModalOpen} transparent animationType="fade" onRequestClose={() => setAmbModalOpen(false)}>
        <View className="flex-1 bg-black/50 justify-center p-5">
          <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-3">
            <Text className="text-lg font-heading font-bold text-slate-900">Add Ambulance Unit</Text>
            <TextInput
              value={newVehNum}
              onChangeText={setNewVehNum}
              placeholder="Vehicle Number (e.g. RN-AMB-03)"
              placeholderTextColor="#94A3B8"
              className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-sm text-slate-900"
            />
            <View className="flex-row gap-2">
              {(['ALS', 'BLS', 'ICU', 'Maternity'] as const).map((t) => (
                <Pressable
                  key={t}
                  onPress={() => setNewVehType(t)}
                  className={`px-3 py-1.5 rounded-full ${newVehType === t ? 'bg-info' : 'bg-slate-100 border border-slate-200'}`}
                >
                  <Text className={`text-xs font-bold ${newVehType === t ? 'text-white' : 'text-slate-600'}`}>{t}</Text>
                </Pressable>
              ))}
            </View>
            <TextInput
              value={newVehLat}
              onChangeText={setNewVehLat}
              keyboardType="numeric"
              placeholder="Latitude (e.g. 18.4555)"
              placeholderTextColor="#94A3B8"
              className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-sm text-slate-900"
            />
            <TextInput
              value={newVehLng}
              onChangeText={setNewVehLng}
              keyboardType="numeric"
              placeholder="Longitude (e.g. 73.9329)"
              placeholderTextColor="#94A3B8"
              className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-sm text-slate-900"
            />
            <View className="flex-row gap-3 mt-1">
              <AppButton
                label="Cancel"
                variant="outline"
                size="md"
                fullWidth={false}
                className="flex-1"
                onPress={() => setAmbModalOpen(false)}
              />
              <AppButton
                label={submittingModal ? 'Saving...' : 'Create'}
                variant="info"
                size="md"
                fullWidth={false}
                className="flex-1"
                loading={submittingModal}
                onPress={() => {
                  const lat = Number(newVehLat);
                  const lng = Number(newVehLng);
                  if (!newVehNum.trim() || !Number.isFinite(lat) || !Number.isFinite(lng)) {
                    setError('Enter valid vehicle number and coordinates.');
                    return;
                  }
                  setSubmittingModal(true);
                  void adminCreateAmbulance({ vehicleNumber: newVehNum, vehicleType: newVehType, lat, lng })
                    .then(() => {
                      setAmbModalOpen(false);
                      setNewVehNum('');
                      setActionMsg('Ambulance unit created.');
                      return loadOverview(true);
                    })
                    .catch((e) => setError(e instanceof Error ? e.message : 'Failed to create ambulance.'))
                    .finally(() => setSubmittingModal(false));
                }}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* Assign Driver Modal */}
      <Modal visible={Boolean(assignAmbId)} transparent animationType="fade" onRequestClose={() => setAssignAmbId(null)}>
        <View className="flex-1 bg-black/50 justify-center p-5">
          <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-2.5 max-h-[70%]">
            <Text className="text-lg font-heading font-bold text-slate-900">Assign Driver</Text>
            <ScrollView contentContainerStyle={{ gap: 8 }}>
              <Pressable
                onPress={() => {
                  if (!assignAmbId) return;
                  void adminAssignDriverToAmbulance(assignAmbId, null)
                    .then(() => {
                      setAssignAmbId(null);
                      setActionMsg('Driver unlinked.');
                      return loadOverview(true);
                    })
                    .catch((e) => setError(e instanceof Error ? e.message : 'Unlink failed.'));
                }}
                className="p-3 rounded-xl bg-slate-100 border border-slate-200"
              >
                <Text className="text-xs font-bold text-slate-600">Unassign Current Driver</Text>
              </Pressable>
              {drivers.map((d) => (
                <Pressable
                  key={d.id}
                  onPress={() => {
                    if (!assignAmbId) return;
                    void adminAssignDriverToAmbulance(assignAmbId, d.id)
                      .then(() => {
                        setAssignAmbId(null);
                        setActionMsg(`Assigned ${d.full_name}.`);
                        return loadOverview(true);
                      })
                      .catch((e) => setError(e instanceof Error ? e.message : 'Assign failed.'));
                  }}
                  className="p-3 rounded-xl bg-slate-100 border border-slate-200"
                >
                  <Text className="text-xs font-bold text-slate-900">{d.full_name}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <AppButton
              label="Close"
              variant="outline"
              size="sm"
              className="mt-1"
              onPress={() => setAssignAmbId(null)}
            />
          </View>
        </View>
      </Modal>

      {/* Assign Ambulance to Driver Modal */}
      <Modal visible={Boolean(assignDrvId)} transparent animationType="fade" onRequestClose={() => setAssignDrvId(null)}>
        <View className="flex-1 bg-black/50 justify-center p-5">
          <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-2.5 max-h-[70%]">
            <Text className="text-lg font-heading font-bold text-[#172033]">Assign Ambulance</Text>
            <ScrollView contentContainerStyle={{ gap: 8 }}>
              {ambulances.filter((a) => a.is_active && !a.driver_id).length === 0 ? (
                <Text className="text-xs text-[#64748B] py-2">
                  No active unassigned ambulances available.
                </Text>
              ) : (
                ambulances
                  .filter((a) => a.is_active && !a.driver_id)
                  .map((amb) => (
                    <Pressable
                      key={amb.id}
                      onPress={() => {
                        if (!assignDrvId) return;
                        void adminAssignDriverToAmbulance(amb.id, assignDrvId)
                          .then(() => {
                            setAssignDrvId(null);
                            setActionMsg(`Assigned ${amb.vehicle_number}.`);
                            return loadOverview(true);
                          })
                          .catch((e) => setError(e instanceof Error ? e.message : 'Assign failed.'));
                      }}
                      className="p-3 rounded-xl bg-slate-100 border border-slate-200"
                    >
                      <Text className="text-xs font-bold text-[#172033]">
                        {amb.vehicle_number} ({amb.vehicle_type})
                      </Text>
                    </Pressable>
                  ))
              )}
            </ScrollView>
            <AppButton
              label="Close"
              variant="secondary"
              size="sm"
              className="mt-1"
              onPress={() => setAssignDrvId(null)}
            />
          </View>
        </View>
      </Modal>

      {/* Provision Driver Modal */}
      <Modal visible={drvModalOpen} transparent animationType="fade" onRequestClose={() => setDrvModalOpen(false)}>
        <View className="flex-1 bg-black/50 justify-center p-5">
          <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-3">
            <Text className="text-lg font-heading font-bold text-slate-900">Provision Driver Account</Text>
            <TextInput value={newDrvName} onChangeText={setNewDrvName} placeholder="Full Name" placeholderTextColor="#94A3B8" className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-sm text-slate-900" />
            <TextInput value={newDrvEmail} onChangeText={setNewDrvEmail} placeholder="Email" placeholderTextColor="#94A3B8" autoCapitalize="none" keyboardType="email-address" className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-sm text-slate-900" />
            <TextInput value={newDrvPhone} onChangeText={setNewDrvPhone} placeholder="Phone (optional)" placeholderTextColor="#94A3B8" keyboardType="phone-pad" className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-sm text-slate-900" />
            <TextInput value={newDrvPassword} onChangeText={setNewDrvPassword} placeholder="Temporary Password" placeholderTextColor="#94A3B8" secureTextEntry className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-sm text-slate-900" />
            <View className="flex-row gap-3 mt-1">
              <Pressable onPress={() => setDrvModalOpen(false)} className="flex-1 min-h-[44px] rounded-xl bg-slate-100 border border-slate-200 items-center justify-center">
                <Text className="text-sm font-semibold text-slate-600">Cancel</Text>
              </Pressable>
              <Pressable
                disabled={submittingModal}
                onPress={() => {
                  if (!newDrvName.trim() || !newDrvEmail.trim() || newDrvPassword.length < 6) {
                    setError('Name, email, and password (6+ chars) are required.');
                    return;
                  }
                  setSubmittingModal(true);
                  void adminProvisionDriver({ email: newDrvEmail, password: newDrvPassword, fullName: newDrvName, phone: newDrvPhone })
                    .then(() => {
                      setDrvModalOpen(false);
                      setNewDrvName('');
                      setNewDrvEmail('');
                      setNewDrvPhone('');
                      setNewDrvPassword('');
                      setActionMsg('Driver provisioned.');
                      return loadOverview(true);
                    })
                    .catch((e) => setError(e instanceof Error ? e.message : 'Provisioning failed.'))
                    .finally(() => setSubmittingModal(false));
                }}
                className="flex-1 min-h-[44px] rounded-xl bg-info items-center justify-center"
              >
                <Text className="text-sm font-bold text-slate-900">{submittingModal ? 'Creating...' : 'Provision'}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Add Hospital Modal */}
      <Modal visible={hospModalOpen} transparent animationType="fade" onRequestClose={() => setHospModalOpen(false)}>
        <View className="flex-1 bg-black/50 justify-center p-5">
          <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-3">
            <Text className="text-lg font-heading font-bold text-slate-900">Add Hospital</Text>
            <TextInput value={newHospName} onChangeText={setNewHospName} placeholder="Hospital Name" placeholderTextColor="#94A3B8" className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-sm text-slate-900" />
            <TextInput value={newHospAddr} onChangeText={setNewHospAddr} placeholder="Branch Address" placeholderTextColor="#94A3B8" className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-sm text-slate-900" />
            <TextInput value={newHospLat} onChangeText={setNewHospLat} keyboardType="numeric" placeholder="Latitude" placeholderTextColor="#94A3B8" className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-sm text-slate-900" />
            <TextInput value={newHospLng} onChangeText={setNewHospLng} keyboardType="numeric" placeholder="Longitude" placeholderTextColor="#94A3B8" className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-sm text-slate-900" />
            <View className="flex-row flex-wrap gap-1.5">
              {(['general', 'cardiac', 'trauma', 'maternity'] as const).map((cap) => {
                const active = newHospCaps.includes(cap);
                return (
                  <Pressable
                    key={cap}
                    onPress={() =>
                      setNewHospCaps((prev) =>
                        prev.includes(cap) ? prev.filter((c) => c !== cap) : [...prev, cap]
                      )
                    }
                    className={`px-2.5 py-1 rounded-full ${active ? 'bg-info' : 'bg-slate-100 border border-slate-200'}`}
                  >
                    <Text className={`text-[10px] font-bold uppercase ${active ? 'text-white' : 'text-slate-600'}`}>{cap}</Text>
                  </Pressable>
                );
              })}
            </View>
            <View className="flex-row gap-3 mt-1">
              <AppButton
                label="Cancel"
                variant="outline"
                size="md"
                fullWidth={false}
                className="flex-1"
                onPress={() => setHospModalOpen(false)}
              />
              <AppButton
                label={submittingModal ? 'Saving...' : 'Create'}
                variant="info"
                size="md"
                fullWidth={false}
                className="flex-1"
                loading={submittingModal}
                onPress={() => {
                  const lat = Number(newHospLat);
                  const lng = Number(newHospLng);
                  if (!newHospName.trim() || !newHospAddr.trim() || !Number.isFinite(lat) || !Number.isFinite(lng)) {
                    setError('Enter valid hospital name, address, and coordinates.');
                    return;
                  }
                  setSubmittingModal(true);
                  void adminCreateHospital({ name: newHospName, branchAddress: newHospAddr, lat, lng, capabilities: newHospCaps })
                    .then(() => {
                      setHospModalOpen(false);
                      setNewHospName('');
                      setNewHospAddr('');
                      setActionMsg('Hospital added (pending verification).');
                      return loadOverview(true);
                    })
                    .catch((e) => setError(e instanceof Error ? e.message : 'Failed to add hospital.'))
                    .finally(() => setSubmittingModal(false));
                }}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* Edit Ambulance Modal */}
      <Modal visible={Boolean(editAmbId)} transparent animationType="fade" onRequestClose={() => setEditAmbId(null)}>
        <View className="flex-1 bg-black/50 justify-center px-5">
          <View className="rounded-2xl bg-white p-5 border border-slate-200 gap-3 shadow-sm">
            <Text className="font-heading text-lg font-bold text-slate-900">Edit Ambulance Unit</Text>
            <TextInput
              value={editVehNum}
              onChangeText={setEditVehNum}
              placeholder="Vehicle Number (e.g. MH-12-RN-0101)"
              placeholderTextColor="#94A3B8"
              className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-sm text-slate-900"
            />
            <View className="flex-row gap-2">
              {(['BLS', 'ALS', 'ICU'] as const).map((t) => (
                <Pressable
                  key={t}
                  onPress={() => setEditVehType(t)}
                  className={`flex-1 py-2 rounded-lg border items-center ${
                    editVehType === t ? 'bg-info border-info' : 'bg-slate-100 border-slate-200'
                  }`}
                >
                  <Text className={`text-xs font-bold ${editVehType === t ? 'text-white' : 'text-slate-600'}`}>
                    {t}
                  </Text>
                </Pressable>
              ))}
            </View>
            <View className="flex-row gap-2">
              <TextInput
                value={editVehLat}
                onChangeText={setEditVehLat}
                placeholder="Latitude"
                placeholderTextColor="#94A3B8"
                keyboardType="numeric"
                className="flex-1 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-sm text-slate-900"
              />
              <TextInput
                value={editVehLng}
                onChangeText={setEditVehLng}
                placeholder="Longitude"
                placeholderTextColor="#94A3B8"
                keyboardType="numeric"
                className="flex-1 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-sm text-slate-900"
              />
            </View>
            <View className="flex-row gap-3 mt-1">
              <Pressable onPress={() => setEditAmbId(null)} className="flex-1 min-h-[44px] rounded-xl bg-slate-100 border border-slate-200 items-center justify-center">
                <Text className="text-sm font-semibold text-slate-600">Cancel</Text>
              </Pressable>
              <Pressable
                disabled={submittingModal}
                onPress={() => {
                  if (!editAmbId) return;
                  const lat = Number(editVehLat);
                  const lng = Number(editVehLng);
                  if (!editVehNum.trim() || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
                    setError('Enter valid vehicle number and coordinates (-90..90, -180..180).');
                    return;
                  }
                  setSubmittingModal(true);
                  void adminUpdateAmbulance({
                    ambulanceId: editAmbId,
                    vehicleNumber: editVehNum.trim(),
                    vehicleType: editVehType,
                    lat,
                    lng,
                  })
                    .then(() => {
                      setEditAmbId(null);
                      setActionMsg('Ambulance unit updated.');
                      return loadOverview(true);
                    })
                    .catch((e) => setError(e instanceof Error ? e.message : 'Failed to update ambulance.'))
                    .finally(() => setSubmittingModal(false));
                }}
                className="flex-1 min-h-[44px] rounded-xl bg-info items-center justify-center"
              >
                <Text className="text-sm font-bold text-slate-900">{submittingModal ? 'Saving...' : 'Save'}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Edit Hospital Modal */}
      <Modal visible={Boolean(editHospId)} transparent animationType="fade" onRequestClose={() => setEditHospId(null)}>
        <View className="flex-1 bg-black/50 justify-center px-5">
          <View className="rounded-2xl bg-white p-5 border border-slate-200 gap-3 shadow-sm">
            <Text className="font-heading text-lg font-bold text-slate-900">Edit Hospital</Text>
            <TextInput
              value={editHospName}
              onChangeText={setEditHospName}
              placeholder="Hospital Name"
              placeholderTextColor="#94A3B8"
              className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-sm text-slate-900"
            />
            <TextInput
              value={editHospAddr}
              onChangeText={setEditHospAddr}
              placeholder="Branch Address"
              placeholderTextColor="#94A3B8"
              className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-sm text-slate-900"
            />
            <View className="flex-row gap-2">
              <TextInput
                value={editHospLat}
                onChangeText={setEditHospLat}
                placeholder="Latitude"
                placeholderTextColor="#94A3B8"
                keyboardType="numeric"
                className="flex-1 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-sm text-slate-900"
              />
              <TextInput
                value={editHospLng}
                onChangeText={setEditHospLng}
                placeholder="Longitude"
                placeholderTextColor="#94A3B8"
                keyboardType="numeric"
                className="flex-1 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-sm text-slate-900"
              />
            </View>
            <View className="flex-row flex-wrap gap-2">
              {(['cardiac', 'trauma', 'maternity', 'general'] as const).map((cap) => {
                const selected = editHospCaps.includes(cap);
                return (
                  <Pressable
                    key={cap}
                    onPress={() =>
                      setEditHospCaps((prev) =>
                        selected ? prev.filter((c) => c !== cap) : [...prev, cap]
                      )
                    }
                    className={`px-3 py-1.5 rounded-lg border ${
                      selected ? 'bg-info border-info' : 'bg-slate-100 border-slate-200'
                    }`}
                  >
                    <Text className={`text-xs font-bold capitalize ${selected ? 'text-white' : 'text-slate-600'}`}>
                      {cap}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <View className="flex-row gap-3 mt-1">
              <AppButton
                label="Cancel"
                variant="outline"
                size="md"
                fullWidth={false}
                className="flex-1"
                onPress={() => setEditHospId(null)}
              />
              <AppButton
                label={submittingModal ? 'Saving...' : 'Save'}
                variant="info"
                size="md"
                fullWidth={false}
                className="flex-1"
                loading={submittingModal}
                onPress={() => {
                  if (!editHospId) return;
                  const lat = Number(editHospLat);
                  const lng = Number(editHospLng);
                  if (!editHospName.trim() || !editHospAddr.trim() || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
                    setError('Enter valid hospital name, address, and coordinates (-90..90, -180..180).');
                    return;
                  }
                  setSubmittingModal(true);
                  void adminUpdateHospital({
                    hospitalId: editHospId,
                    name: editHospName.trim(),
                    branchAddress: editHospAddr.trim(),
                    lat,
                    lng,
                    capabilities: editHospCaps,
                  })
                    .then(() => {
                      setEditHospId(null);
                      setActionMsg('Hospital updated.');
                      return loadOverview(true);
                    })
                    .catch((e) => setError(e instanceof Error ? e.message : 'Failed to update hospital.'))
                    .finally(() => setSubmittingModal(false));
                }}
              />
            </View>
          </View>
        </View>
      </Modal>
      {/* Driver Detail Modal */}
      <Modal
        visible={Boolean(detailDriverId)}
        transparent
        animationType="fade"
        onRequestClose={() => setDetailDriverId(null)}
      >
        <View className="flex-1 bg-black/50 justify-center p-5">
          <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-3">
            {(() => {
              const drv = drivers.find((d) => d.id === detailDriverId);
              const linked = drv ? ambulances.find((a) => a.driver_id === drv.id) : undefined;
              if (!drv) {
                return (
                  <Text className="text-xs text-slate-500">Driver record unavailable.</Text>
                );
              }
              return (
                <>
                  <Text className="text-lg font-heading font-bold text-[#172033]">
                    {drv.full_name}
                  </Text>
                  <View className="rounded-2xl bg-slate-100 border border-slate-200 p-3.5 gap-1.5">
                    <Text className="text-xs text-slate-700">
                      Phone: {drv.phone ?? 'Not provided'}
                    </Text>
                    <Text className="text-xs text-slate-700">
                      Driver ID: {drv.id.slice(0, 8)}
                    </Text>
                    <Text className="text-xs text-slate-700">
                      Assigned Vehicle:{' '}
                      {linked
                        ? `${linked.vehicle_number} (${linked.vehicle_type})`
                        : 'Unassigned'}
                    </Text>
                    {linked ? (
                      <>
                        <Text className="text-xs text-slate-700 capitalize">
                          Availability: {linked.driver_availability}
                        </Text>
                        <Text className="text-xs text-slate-700 capitalize">
                          Status: {linked.status}
                        </Text>
                        <Text className="text-xs text-slate-600">
                          GPS: {linked.lat.toFixed(4)}, {linked.lng.toFixed(4)}
                        </Text>
                      </>
                    ) : null}
                  </View>
                  <View className="gap-2 mt-1">
                    {linked ? (
                      <>
                        <AppButton
                          label={
                            linked.driver_availability === 'online'
                              ? 'Set Offline'
                              : 'Set Online'
                          }
                          variant={
                            linked.driver_availability === 'online' ? 'secondary' : 'success'
                          }
                          size="md"
                          onPress={() => {
                            const nextAvail =
                              linked.driver_availability === 'online' ? 'offline' : 'online';
                            void adminSetDriverAvailability(linked.id, nextAvail)
                              .then(() => {
                                setActionMsg(`${drv.full_name} set ${nextAvail}.`);
                                return loadOverview(true);
                              })
                              .catch((err) =>
                                setError(
                                  err instanceof Error
                                    ? err.message
                                    : 'Unable to update driver availability.'
                                )
                              );
                          }}
                        />
                        <AppButton
                          label="Track on Live Map"
                          variant="info"
                          size="md"
                          onPress={() => {
                            setDetailDriverId(null);
                            setSelectedMapEntity({ kind: 'driver', id: linked.id });
                            setTab('map');
                          }}
                        />
                        <AppButton
                          label="Reassign Ambulance"
                          variant="outline"
                          size="md"
                          onPress={() => {
                            setDetailDriverId(null);
                            setAssignAmbId(linked.id);
                          }}
                        />
                      </>
                    ) : (
                      <AppButton
                        label="Assign Ambulance"
                        variant="success"
                        size="md"
                        onPress={() => {
                          setDetailDriverId(null);
                          setAssignDrvId(drv.id);
                        }}
                      />
                    )}
                    <AppButton
                      label="Close"
                      variant="outline"
                      size="sm"
                      onPress={() => setDetailDriverId(null)}
                    />
                  </View>
                </>
              );
            })()}
          </View>
        </View>
      </Modal>
      {/* Ambulance Detail Modal */}
      <Modal
        visible={Boolean(detailAmbId)}
        transparent
        animationType="fade"
        onRequestClose={() => setDetailAmbId(null)}
      >
        <View className="flex-1 bg-black/50 justify-center p-5">
          <View className="bg-white rounded-3xl p-5 border border-slate-200 gap-3">
            {(() => {
              const amb = ambulances.find((a) => a.id === detailAmbId);
              if (!amb) {
                return (
                  <Text className="text-xs text-slate-500">Ambulance record unavailable.</Text>
                );
              }
              const linkedDrv = amb.driver_id
                ? drivers.find((d) => d.id === amb.driver_id)
                : undefined;
              const activeReq = requests.find(
                (r) =>
                  r.ambulance_id === amb.id &&
                  ['assigned', 'en_route', 'arrived', 'in_transit'].includes(r.status)
              );
              const detailGpsStatus = getFleetGpsStatus({
                isActive: amb.is_active,
                isSimulated: amb.is_simulated,
                driverAvailability: amb.driver_availability,
                operationalStatus: amb.status,
                lastLocationAt: amb.last_location_at,
              });
              return (
                <>
                  <View className="flex-row items-center gap-2 flex-wrap">
                    <Text className="text-lg font-heading font-bold text-[#172033]">
                      {amb.vehicle_number} ({amb.vehicle_type})
                    </Text>
                    {amb.is_simulated ? <SimulatedBadge /> : null}
                    {detailGpsStatus.label ? (
                      <View
                        className={`px-2 py-0.5 rounded-full border ${
                          detailGpsStatus.kind === 'live'
                            ? 'bg-emerald-50 border-emerald-200'
                            : detailGpsStatus.kind === 'idle_demo'
                              ? 'bg-indigo-50 border-indigo-200'
                              : 'bg-amber-50 border-amber-200'
                        }`}
                      >
                        <Text
                          className={`text-[10px] font-bold ${
                            detailGpsStatus.kind === 'live'
                              ? 'text-emerald-700'
                              : detailGpsStatus.kind === 'idle_demo'
                                ? 'text-indigo-700'
                                : 'text-amber-700'
                          }`}
                        >
                          {detailGpsStatus.label}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <View className="rounded-2xl bg-slate-100 border border-slate-200 p-3.5 gap-1.5">
                    <Text className="text-xs text-slate-700">
                      Unit Type: {amb.is_simulated ? 'Simulated Demo' : 'Real Fleet'}
                    </Text>
                    <Text className="text-xs text-slate-700">
                      Active Status: {amb.is_active ? 'Active' : 'Disabled'}
                    </Text>
                    <Text className="text-xs text-slate-700 capitalize">
                      Availability: {amb.driver_availability}
                    </Text>
                    <Text className="text-xs text-slate-700 capitalize">
                      Operational Status: {amb.status}
                    </Text>
                    <Text className="text-xs text-slate-700">
                      Assigned Driver: {linkedDrv?.full_name ?? amb.driver_name ?? 'Unassigned'}
                      {linkedDrv?.phone ? ` • ${linkedDrv.phone}` : ''}
                    </Text>
                    <Text className="text-xs text-slate-700">
                      GPS: {amb.lat.toFixed(4)}, {amb.lng.toFixed(4)}
                    </Text>
                    <Text className="text-xs text-slate-600">
                      Last Update:{' '}
                      {amb.last_location_at
                        ? new Date(amb.last_location_at).toLocaleString()
                        : 'No GPS timestamp'}
                    </Text>
                    <Text className="text-xs text-slate-700">
                      Active Request:{' '}
                      {activeReq
                        ? `${activeReq.id.slice(0, 8)} • ${activeReq.status}`
                        : 'None'}
                    </Text>
                  </View>
                  <View className="gap-2 mt-1">
                    <AppButton
                      label="Track on Live Map"
                      variant="info"
                      size="md"
                      onPress={() => {
                        setDetailAmbId(null);
                        setSelectedMapEntity({ kind: 'driver', id: amb.id });
                        setTab('map');
                      }}
                    />
                    <AppButton
                      label="Assign / Reassign Driver"
                      variant="outline"
                      size="md"
                      onPress={() => {
                        setDetailAmbId(null);
                        setAssignAmbId(amb.id);
                      }}
                    />
                    <AppButton
                      label="Edit Ambulance"
                      variant="outline"
                      size="md"
                      onPress={() => {
                        setDetailAmbId(null);
                        setEditAmbId(amb.id);
                        setEditVehNum(amb.vehicle_number);
                        setEditVehType(
                          amb.vehicle_type === 'ALS' || amb.vehicle_type === 'ICU'
                            ? amb.vehicle_type
                            : 'BLS'
                        );
                        setEditVehLat(String(amb.lat));
                        setEditVehLng(String(amb.lng));
                      }}
                    />
                    {amb.is_simulated ? (
                      <AppButton
                        label="Reset to Base Location"
                        variant="secondary"
                        size="md"
                        onPress={() =>
                          Alert.alert(
                            'Reset to Base Location',
                            `Reset ${amb.vehicle_number} to its default base chowk?`,
                            [
                              { text: 'Cancel', style: 'cancel' },
                              {
                                text: 'Reset',
                                onPress: () =>
                                  void adminResetSimulatedAmbulance(amb.id)
                                    .then(() => {
                                      setDetailAmbId(null);
                                      Alert.alert(
                                        'Reset Complete',
                                        `${amb.vehicle_number} returned to base location.`
                                      );
                                      return loadOverview(true);
                                    })
                                    .catch((err: unknown) => {
                                      Alert.alert(
                                        'Reset Failed',
                                        err instanceof Error
                                          ? err.message
                                          : 'Unable to reset ambulance.'
                                      );
                                    }),
                              },
                            ]
                          )
                        }
                      />
                    ) : null}
                    <AppButton
                      label="Close"
                      variant="outline"
                      size="sm"
                      onPress={() => setDetailAmbId(null)}
                    />
                  </View>
                </>
              );
            })()}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
