import { Camera, GeoJSONSource, Layer, Map } from '@maplibre/maplibre-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RoleHeaderBar } from '@/components/RoleHeaderBar';
import { SimulatedBadge } from '@/components/SimulatedBadge';
import {
  adminAssignDriverToAmbulance,
  adminCancelRequest,
  adminCreateAmbulance,
  adminCreateHospital,
  adminProvisionDriver,
  adminRetryDispatch,
  fetchFleetOverview,
  type FleetOverview,
  seedSimulatedFleet,
  toggleAmbulanceActive,
  toggleHospitalActive,
  toggleHospitalVerification,
} from '@/services/admin';
import { supabase } from '@/services/supabase';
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
  const profile = useAuthStore((s) => s.profile);
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [signingOut, setSigningOut] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [overview, setOverview] = useState<FleetOverview | null>(null);

  const [fleetSearch, setFleetSearch] = useState('');
  const [fleetTypeFilter, setFleetTypeFilter] = useState<string>('ALL');
  const [driverSearch, setDriverSearch] = useState('');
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
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadOverview]);

  const handleSeedFleet = () => {
    if (seeding) return;
    Alert.alert(
      'Seed Simulated Fleet',
      'Seed or refresh the 4 simulated demo ambulances around Keystone Campus?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Confirm',
          onPress: () => {
            void (async () => {
              setSeeding(true);
              setError(null);
              setActionMsg(null);
              try {
                await seedSimulatedFleet();
                setActionMsg('Simulated fleet seeded/refreshed.');
                await loadOverview(true);
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Unable to seed simulated fleet.');
              } finally {
                setSeeding(false);
              }
            })();
          },
        },
      ]
    );
  };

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

  const availableCount = ambulances.filter((a) => a.status === 'available').length;
  const onlineDriversCount = ambulances.filter((a) => a.driver_availability === 'online').length;
  const searchingCount = requests.filter((r) => r.status === 'requested').length;
  const enRouteCount = requests.filter((r) => r.status === 'en_route').length;
  const arrivedCount = requests.filter((r) => r.status === 'arrived').length;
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
    return (
      !q ||
      d.full_name.toLowerCase().includes(q) ||
      (d.phone ?? '').toLowerCase().includes(q)
    );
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

  return (
    <SafeAreaView className="flex-1 bg-bgPrimary">
      <RoleHeaderBar
        role="admin"
        onSignOut={handleSignOut}
        isSigningOut={signingOut}
      />

      {/* Segmented Navigation */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="max-h-[52px] bg-bgSurface border-b border-slate-200 px-3"
        contentContainerStyle={{ alignItems: 'center', gap: 8 }}
      >
        {(
          [
            { key: 'overview', label: 'Overview' },
            { key: 'map', label: 'Live Map' },
            { key: 'fleet', label: `Fleet (${ambulances.length})` },
            { key: 'drivers', label: `Drivers (${drivers.length})` },
            { key: 'requests', label: `Requests (${requests.length})` },
            { key: 'hospitals', label: `Hospitals (${hospitals.length})` },
            { key: 'analytics', label: 'Analytics' },
            { key: 'audit', label: `Audit (${auditLogs.length})` },
          ] as const
        ).map((item) => (
          <Pressable
            key={item.key}
            onPress={() => setTab(item.key)}
            className={`px-3.5 py-2 rounded-full ${
              tab === item.key ? 'bg-slate-900' : 'bg-slate-100'
            }`}
          >
            <Text
              className={`text-xs font-bold ${
                tab === item.key ? 'text-white' : 'text-slate-700'
              }`}
            >
              {item.label}
            </Text>
          </Pressable>
        ))}
      </ScrollView>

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
          <>
            <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200">
              <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Fleet Command
              </Text>
              <Text className="text-2xl font-bold text-slate-900 mt-1">
                {profile?.full_name ?? 'ResQNow Admin'}
              </Text>
              <Text className="text-xs text-slate-500 mt-0.5">
                {user?.email ?? 'Verified Administrator'}
              </Text>

              {loading ? (
                <ActivityIndicator color="#0F172A" style={{ marginTop: 16 }} />
              ) : (
                <View className="flex-row flex-wrap gap-2.5 mt-4">
                  {[
                    { label: 'Available Units', value: `${availableCount}/${ambulances.length}` },
                    { label: 'Online Drivers', value: String(onlineDriversCount) },
                    { label: 'Searching', value: String(searchingCount) },
                    { label: 'En Route', value: String(enRouteCount) },
                    { label: 'Arrived', value: String(arrivedCount) },
                    { label: 'Completed', value: String(completedCount) },
                    { label: 'Cancelled', value: String(cancelledCount) },
                    { label: 'Pending Offers', value: String(overview?.pendingOffersCount ?? 0) },
                    { label: 'Verified Hospitals', value: `${verifiedHospitalsCount}/${hospitals.length}` },
                  ].map((m) => (
                    <View
                      key={m.label}
                      className="w-[31%] bg-slate-50 rounded-2xl p-3 border border-slate-200"
                    >
                      <Text className="text-[10px] font-semibold text-slate-500">{m.label}</Text>
                      <Text className="text-lg font-bold text-slate-900 mt-0.5">{m.value}</Text>
                    </View>
                  ))}
                </View>
              )}
            </View>

            <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 gap-3">
              <View className="flex-row items-center justify-between">
                <Text className="text-base font-bold text-slate-900">
                  Simulation Controls
                </Text>
                <SimulatedBadge label="DEMO" />
              </View>
              <Pressable
                onPress={handleSeedFleet}
                disabled={seeding}
                className="min-h-[46px] rounded-2xl bg-info items-center justify-center"
              >
                {seeding ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text className="text-xs font-bold text-white">
                    Seed / Refresh Simulated Fleet
                  </Text>
                )}
              </Pressable>
            </View>
          </>
        ) : null}

        {tab === 'fleet' ? (
          <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 gap-3">
            <View className="flex-row items-center justify-between">
              <Text className="text-base font-bold text-slate-900">
                Ambulance Fleet ({filteredAmbulances.length})
              </Text>
              <Pressable
                onPress={() => setAmbModalOpen(true)}
                className="px-3 py-1.5 rounded-xl bg-slate-900"
              >
                <Text className="text-xs font-bold text-white">+ Add Unit</Text>
              </Pressable>
            </View>
            <TextInput
              value={fleetSearch}
              onChangeText={setFleetSearch}
              placeholder="Search vehicle or driver..."
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900"
            />
            <View className="flex-row flex-wrap gap-1.5">
              {['ALL', 'ALS', 'BLS', 'ICU', 'Maternity'].map((t) => (
                <Pressable
                  key={t}
                  onPress={() => setFleetTypeFilter(t)}
                  className={`px-2.5 py-1 rounded-full ${
                    fleetTypeFilter === t ? 'bg-slate-900' : 'bg-slate-100'
                  }`}
                >
                  <Text
                    className={`text-[10px] font-bold ${
                      fleetTypeFilter === t ? 'text-white' : 'text-slate-700'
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
              filteredAmbulances.map((amb) => (
                <View
                  key={amb.id}
                  className="rounded-2xl bg-slate-50 border border-slate-200 p-3 flex-row items-center justify-between"
                >
                  <View className="flex-1 pr-2">
                    <Text className="text-sm font-bold text-slate-900">
                      {amb.vehicle_number} ({amb.vehicle_type})
                    </Text>
                    <Text className="text-xs text-slate-600 mt-0.5">
                      {amb.driver_name} • {amb.status} • {amb.driver_availability}
                    </Text>
                    <Text className="text-[10px] text-slate-400 mt-0.5">
                      {amb.lat.toFixed(4)}, {amb.lng.toFixed(4)}
                    </Text>
                  </View>
                  <View className="items-end gap-1.5">
                    {amb.is_simulated ? <SimulatedBadge label="SIM" /> : null}
                    <Pressable
                      onPress={() => setAssignAmbId(amb.id)}
                      className="px-2.5 py-1 rounded-lg border bg-blue-50 border-blue-200"
                    >
                      <Text className="text-[10px] font-bold text-info">Assign</Text>
                    </Pressable>
                    <Pressable
                      onPress={() =>
                        void toggleAmbulanceActive(amb.id, !amb.is_active).then(() =>
                          loadOverview(true)
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg border ${
                        amb.is_active
                          ? 'bg-emerald-50 border-emerald-200'
                          : 'bg-slate-200 border-slate-300'
                      }`}
                    >
                      <Text className="text-[10px] font-bold text-slate-800">
                        {amb.is_active ? 'Active' : 'Disabled'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ))
            )}
          </View>
        ) : null}

        {tab === 'drivers' ? (
          <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 gap-3">
            <View className="flex-row items-center justify-between">
              <Text className="text-base font-bold text-slate-900">
                Registered Drivers ({filteredDrivers.length})
              </Text>
              <Pressable
                onPress={() => setDrvModalOpen(true)}
                className="px-3 py-1.5 rounded-xl bg-slate-900"
              >
                <Text className="text-xs font-bold text-white">+ Provision</Text>
              </Pressable>
            </View>
            <TextInput
              value={driverSearch}
              onChangeText={setDriverSearch}
              placeholder="Search driver name or phone..."
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900"
            />
            {filteredDrivers.length === 0 ? (
              <Text className="text-xs text-slate-500">
                No driver accounts provisioned yet. Provision via Supabase Auth + SQL Editor.
              </Text>
            ) : (
              filteredDrivers.map((drv) => {
                const linked = ambulances.find((a) => a.driver_id === drv.id);
                return (
                  <View
                    key={drv.id}
                    className="rounded-2xl bg-slate-50 border border-slate-200 p-3"
                  >
                    <Text className="text-xs font-bold text-slate-900">
                      {drv.full_name} {drv.phone ? `• ${drv.phone}` : ''}
                    </Text>
                    <Text className="text-[11px] text-slate-600 mt-0.5">
                      {linked
                        ? `${linked.vehicle_number} (${linked.vehicle_type}) • ${linked.driver_availability} • ${linked.status}`
                        : 'No ambulance linked'}
                    </Text>
                  </View>
                );
              })
            )}
          </View>
        ) : null}

        {tab === 'requests' ? (
          <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 gap-3">
            <View className="flex-row items-center justify-between">
              <Text className="text-base font-bold text-slate-900">
                Requests ({filteredRequests.length})
              </Text>
              <View className="flex-row gap-1.5">
                {(['all', 'active', 'closed'] as const).map((f) => (
                  <Pressable
                    key={f}
                    onPress={() => setRequestFilter(f)}
                    className={`px-2.5 py-1 rounded-full ${
                      requestFilter === f ? 'bg-slate-900' : 'bg-slate-100'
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
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900"
            />
            {filteredRequests.length === 0 ? (
              <Text className="text-xs text-slate-500">No matching requests.</Text>
            ) : (
              filteredRequests.map((req) => (
                <View
                  key={req.id}
                  className="rounded-2xl bg-slate-50 border border-slate-200 p-3 flex-row items-center justify-between"
                >
                  <View className="flex-1 pr-2">
                    <Text className="text-xs font-bold text-slate-900 uppercase">
                      {req.emergency_type} • {req.status.replace('_', ' ')}
                    </Text>
                    <Text className="text-[11px] text-slate-500 mt-0.5">
                      {req.hospital_name ?? `${req.pickup_lat.toFixed(4)}, ${req.pickup_lng.toFixed(4)}`}
                    </Text>
                    <Text className="text-[10px] text-slate-400 mt-0.5">
                      {new Date(req.requested_at).toLocaleString()}
                    </Text>
                  </View>
                  <View className="flex-row items-center gap-2">
                    {['requested', 'assigned', 'en_route'].includes(req.status) ? (
                      <Pressable
                        onPress={() => handleCancelRequest(req.id)}
                        className="px-2.5 py-1 rounded-lg bg-rose-100 border border-rose-200"
                      >
                        <Text className="text-[10px] font-bold text-emergencyDark">Cancel</Text>
                      </Pressable>
                    ) : null}
                    {['requested', 'no_ambulance'].includes(req.status) ? (
                      <Pressable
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
                        className="px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200"
                      >
                        <Text className="text-[10px] font-bold text-info">Retry</Text>
                      </Pressable>
                    ) : null}
                    {req.is_simulated ? <SimulatedBadge label="SIM" /> : null}
                  </View>
                </View>
              ))
            )}
          </View>
        ) : null}

        {tab === 'map' ? (
          <View className="bg-bgSurface rounded-3xl overflow-hidden border border-slate-200 h-[420px]">
            <Map
              style={{ flex: 1 }}
              mapStyle="https://tiles.openfreemap.org/styles/liberty"
            >
              <Camera
                initialViewState={{
                  center: [
                    ambulances[0]?.lng ?? 73.9329,
                    ambulances[0]?.lat ?? 18.4555,
                  ],
                  zoom: 12,
                }}
              />
              <GeoJSONSource id="admin-fleet-source" data={fleetGeoJson}>
                <Layer
                  id="admin-fleet-layer"
                  type="circle"
                  paint={{
                    'circle-radius': 9,
                    'circle-color': '#E11D48',
                    'circle-stroke-width': 2,
                    'circle-stroke-color': '#FFFFFF',
                  }}
                />
              </GeoJSONSource>
            </Map>
          </View>
        ) : null}

        {tab === 'analytics' ? (
          <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 gap-3">
            <Text className="text-base font-bold text-slate-900">
              Operations Analytics
            </Text>
            {(['general', 'cardiac', 'trauma', 'maternity'] as const).map((cat) => {
              const count = requests.filter((r) => r.emergency_type === cat).length;
              return (
                <View
                  key={cat}
                  className="flex-row items-center justify-between py-2 border-b border-slate-100"
                >
                  <Text className="text-xs font-semibold uppercase text-slate-700">{cat}</Text>
                  <Text className="text-sm font-bold text-slate-900">{count} requests</Text>
                </View>
              );
            })}
          </View>
        ) : null}

        {tab === 'audit' ? (
          <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 gap-2.5">
            <Text className="text-base font-bold text-slate-900">
              Admin Audit Logs ({auditLogs.length})
            </Text>
            {auditLogs.length === 0 ? (
              <Text className="text-xs text-slate-500">No audit entries yet.</Text>
            ) : (
              auditLogs.map((log) => (
                <View
                  key={log.id}
                  className="rounded-2xl bg-slate-50 border border-slate-200 p-3"
                >
                  <Text className="text-xs font-bold text-slate-900">
                    {log.action} • {log.target_type}
                  </Text>
                  <Text className="text-[10px] text-slate-500 mt-0.5">
                    {new Date(log.created_at).toLocaleString()}
                  </Text>
                </View>
              ))
            )}
          </View>
        ) : null}

        {tab === 'hospitals' ? (
          <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 gap-3">
            <View className="flex-row items-center justify-between">
              <Text className="text-base font-bold text-slate-900">
                Hospitals ({filteredHospitals.length})
              </Text>
              <Pressable
                onPress={() => setHospModalOpen(true)}
                className="px-3 py-1.5 rounded-xl bg-slate-900"
              >
                <Text className="text-xs font-bold text-white">+ Add Hospital</Text>
              </Pressable>
            </View>
            <TextInput
              value={hospitalSearch}
              onChangeText={setHospitalSearch}
              placeholder="Search hospital name or address..."
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900"
            />
            <View className="flex-row flex-wrap gap-1.5">
              {['all', 'cardiac', 'trauma', 'maternity', 'general'].map((c) => (
                <Pressable
                  key={c}
                  onPress={() => setHospitalCapFilter(c)}
                  className={`px-2.5 py-1 rounded-full ${
                    hospitalCapFilter === c ? 'bg-slate-900' : 'bg-slate-100'
                  }`}
                >
                  <Text
                    className={`text-[10px] font-bold uppercase ${
                      hospitalCapFilter === c ? 'text-white' : 'text-slate-700'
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
                  className="rounded-2xl bg-slate-50 border border-slate-200 p-3 flex-row items-center justify-between"
                >
                  <View className="flex-1 pr-2">
                    <Text className="text-xs font-bold text-slate-900">{h.name}</Text>
                    <Text className="text-[11px] text-slate-500 mt-0.5">
                      {h.branch_address}
                    </Text>
                    <Text className="text-[10px] text-slate-400 mt-0.5">
                      {h.verification_status} • {h.capabilities.join(', ')}
                    </Text>
                  </View>
                  <View className="flex-row items-center gap-1.5">
                    <Pressable
                      onPress={() =>
                        void toggleHospitalVerification(
                          h.id,
                          h.verification_status === 'verified' ? 'pending_verification' : 'verified'
                        ).then(() => loadOverview(true))
                      }
                      className="px-2.5 py-1 rounded-lg border bg-blue-50 border-blue-200"
                    >
                      <Text className="text-[10px] font-bold text-info">
                        {h.verification_status === 'verified' ? 'Verified' : 'Verify'}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() =>
                        void toggleHospitalActive(h.id, !h.is_active).then(() =>
                          loadOverview(true)
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg border ${
                        h.is_active
                          ? 'bg-emerald-50 border-emerald-200'
                          : 'bg-slate-200 border-slate-300'
                      }`}
                    >
                      <Text className="text-[10px] font-bold text-slate-800">
                        {h.is_active ? 'Active' : 'Disabled'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ))
            )}
          </View>
        ) : null}
      </ScrollView>

      {/* Add Ambulance Modal */}
      <Modal visible={ambModalOpen} transparent animationType="fade" onRequestClose={() => setAmbModalOpen(false)}>
        <View className="flex-1 bg-black/50 justify-center p-5">
          <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 gap-3">
            <Text className="text-lg font-bold text-slate-900">Add Ambulance Unit</Text>
            <TextInput
              value={newVehNum}
              onChangeText={setNewVehNum}
              placeholder="Vehicle Number (e.g. RN-AMB-03)"
              className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
            />
            <View className="flex-row gap-2">
              {(['ALS', 'BLS', 'ICU', 'Maternity'] as const).map((t) => (
                <Pressable
                  key={t}
                  onPress={() => setNewVehType(t)}
                  className={`px-3 py-1.5 rounded-full ${newVehType === t ? 'bg-slate-900' : 'bg-slate-100'}`}
                >
                  <Text className={`text-xs font-bold ${newVehType === t ? 'text-white' : 'text-slate-700'}`}>{t}</Text>
                </Pressable>
              ))}
            </View>
            <TextInput
              value={newVehLat}
              onChangeText={setNewVehLat}
              keyboardType="numeric"
              placeholder="Latitude (e.g. 18.4555)"
              className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
            />
            <TextInput
              value={newVehLng}
              onChangeText={setNewVehLng}
              keyboardType="numeric"
              placeholder="Longitude (e.g. 73.9329)"
              className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
            />
            <View className="flex-row gap-3 mt-1">
              <Pressable onPress={() => setAmbModalOpen(false)} className="flex-1 min-h-[44px] rounded-xl bg-slate-100 items-center justify-center">
                <Text className="text-sm font-semibold text-slate-800">Cancel</Text>
              </Pressable>
              <Pressable
                disabled={submittingModal}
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
                className="flex-1 min-h-[44px] rounded-xl bg-info items-center justify-center"
              >
                <Text className="text-sm font-bold text-white">{submittingModal ? 'Saving...' : 'Create'}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Assign Driver Modal */}
      <Modal visible={Boolean(assignAmbId)} transparent animationType="fade" onRequestClose={() => setAssignAmbId(null)}>
        <View className="flex-1 bg-black/50 justify-center p-5">
          <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 gap-2.5 max-h-[70%]">
            <Text className="text-lg font-bold text-slate-900">Assign Driver</Text>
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
                <Text className="text-xs font-bold text-slate-700">Unassign Current Driver</Text>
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
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200"
                >
                  <Text className="text-xs font-bold text-slate-900">{d.full_name}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <Pressable onPress={() => setAssignAmbId(null)} className="min-h-[42px] rounded-xl bg-slate-200 items-center justify-center mt-1">
              <Text className="text-xs font-bold text-slate-800">Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Provision Driver Modal */}
      <Modal visible={drvModalOpen} transparent animationType="fade" onRequestClose={() => setDrvModalOpen(false)}>
        <View className="flex-1 bg-black/50 justify-center p-5">
          <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 gap-3">
            <Text className="text-lg font-bold text-slate-900">Provision Driver Account</Text>
            <TextInput value={newDrvName} onChangeText={setNewDrvName} placeholder="Full Name" className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900" />
            <TextInput value={newDrvEmail} onChangeText={setNewDrvEmail} placeholder="Email" autoCapitalize="none" keyboardType="email-address" className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900" />
            <TextInput value={newDrvPhone} onChangeText={setNewDrvPhone} placeholder="Phone (optional)" keyboardType="phone-pad" className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900" />
            <TextInput value={newDrvPassword} onChangeText={setNewDrvPassword} placeholder="Temporary Password" secureTextEntry className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900" />
            <View className="flex-row gap-3 mt-1">
              <Pressable onPress={() => setDrvModalOpen(false)} className="flex-1 min-h-[44px] rounded-xl bg-slate-100 items-center justify-center">
                <Text className="text-sm font-semibold text-slate-800">Cancel</Text>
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
                <Text className="text-sm font-bold text-white">{submittingModal ? 'Creating...' : 'Provision'}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Add Hospital Modal */}
      <Modal visible={hospModalOpen} transparent animationType="fade" onRequestClose={() => setHospModalOpen(false)}>
        <View className="flex-1 bg-black/50 justify-center p-5">
          <View className="bg-bgSurface rounded-3xl p-5 border border-slate-200 gap-3">
            <Text className="text-lg font-bold text-slate-900">Add Hospital</Text>
            <TextInput value={newHospName} onChangeText={setNewHospName} placeholder="Hospital Name" className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900" />
            <TextInput value={newHospAddr} onChangeText={setNewHospAddr} placeholder="Branch Address" className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900" />
            <TextInput value={newHospLat} onChangeText={setNewHospLat} keyboardType="numeric" placeholder="Latitude" className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900" />
            <TextInput value={newHospLng} onChangeText={setNewHospLng} keyboardType="numeric" placeholder="Longitude" className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900" />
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
                    className={`px-2.5 py-1 rounded-full ${active ? 'bg-slate-900' : 'bg-slate-100'}`}
                  >
                    <Text className={`text-[10px] font-bold uppercase ${active ? 'text-white' : 'text-slate-700'}`}>{cap}</Text>
                  </Pressable>
                );
              })}
            </View>
            <View className="flex-row gap-3 mt-1">
              <Pressable onPress={() => setHospModalOpen(false)} className="flex-1 min-h-[44px] rounded-xl bg-slate-100 items-center justify-center">
                <Text className="text-sm font-semibold text-slate-800">Cancel</Text>
              </Pressable>
              <Pressable
                disabled={submittingModal}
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
                className="flex-1 min-h-[44px] rounded-xl bg-info items-center justify-center"
              >
                <Text className="text-sm font-bold text-white">{submittingModal ? 'Saving...' : 'Create'}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
