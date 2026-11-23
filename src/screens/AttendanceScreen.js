import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { SafeAreaView, View, Text, StyleSheet, Image, TouchableOpacity, ScrollView, Alert, ActivityIndicator, Platform, Modal, TextInput, RefreshControl } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import BottomNav from '../components/BottomNav';
import { endBreak, getAttendanceStatus, punchInWithPhoto, punchOutWithPhoto, startBreak, listMyLeaveRequests, getMyLeaveCategories, getMyProfile, API_BASE_URL, getTeamLeaderStatus, submitOutdoorDutyRequest, getMyOutdoorDutyRequests, cancelOutdoorDutyRequest, getLateArrivalSettings, getMyLateRequests } from '../config/api';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { formatAddress, locationTrackingService } from '../services/locationService';
// NOTE: Avoid static import of expo-location on web to prevent bundler crash; use dynamic import when needed
import { notifyError, notifyInfo, notifySuccess } from '../utils/notify';
import { syncService } from '../services/syncService';

export default function AttendanceScreen({ navigation }) {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [photoPreview, setPhotoPreview] = useState(null); // uri string
  const [photoTimerId, setPhotoTimerId] = useState(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifLeaves, setNotifLeaves] = useState([]); // includes APPROVED and REJECTED
  const [unseenCount, setUnseenCount] = useState(0);
  const [leaveBalance, setLeaveBalance] = useState(0);
  const [hasLeavePolicy, setHasLeavePolicy] = useState(false);
  const [user, setUser] = useState(null);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);

  // Late Arrival Approval Setting & My Late Requests State
  const [lateApprovalEnabled, setLateApprovalEnabled] = useState(false);
  const [showMyLateModal, setShowMyLateModal] = useState(false);
  const [myLateRequests, setMyLateRequests] = useState([]);
  const [myLateLoading, setMyLateLoading] = useState(false);
  const [myLateFilter, setMyLateFilter] = useState('ALL');

  const loadLateSettings = async () => {
    try {
      const res = await getLateArrivalSettings();
      if (res?.success) {
        setLateApprovalEnabled(Boolean(res.enabled));
        AsyncStorage.setItem('cached_late_approval_enabled', res.enabled ? 'true' : 'false').catch(() => {});
      }
    } catch (_) {}
  };

  const loadMyLateRequests = async () => {
    setMyLateLoading(true);
    try {
      const res = await getMyLateRequests();
      if (res?.success) {
        setMyLateRequests(res.list || []);
      }
    } catch (e) {
      console.error('Failed to load my late requests:', e);
    } finally {
      setMyLateLoading(false);
    }
  };

  // Outdoor Duty State
  const [showOutdoorModal, setShowOutdoorModal] = useState(false);
  const [odTab, setOdTab] = useState('apply'); // 'apply' | 'history'
  const [odDates, setOdDates] = useState([new Date().toISOString().slice(0, 10)]);
  const [odLocation, setOdLocation] = useState('');
  const [odClient, setOdClient] = useState('');
  const [odReason, setOdReason] = useState('');
  const [odRemarks, setOdRemarks] = useState('');
  const [odFromTime, setOdFromTime] = useState('');
  const [odToTime, setOdToTime] = useState('');
  const [odSubmitting, setOdSubmitting] = useState(false);
  const [myOdList, setMyOdList] = useState([]);
  const [myOdLoading, setMyOdLoading] = useState(false);
  const [showOdDatePicker, setShowOdDatePicker] = useState(false);

  const loadMyOdRequests = async () => {
    setMyOdLoading(true);
    try {
      const resp = await getMyOutdoorDutyRequests();
      if (resp?.success) {
        setMyOdList(resp.list || []);
      }
    } catch (e) {
      console.error('Failed to load outdoor duty requests:', e);
    } finally {
      setMyOdLoading(false);
    }
  };

  const handleSubmittingOutdoor = async () => {
    if (!odLocation.trim()) {
      notifyError('Please enter visit location');
      return;
    }
    if (!odReason.trim()) {
      notifyError('Please enter reason for outdoor duty');
      return;
    }
    if (odDates.length === 0) {
      notifyError('Please select at least one date');
      return;
    }

    // Client-side validation: Block if attendance / punch is already marked for any selected date
    const todayStr = new Date().toISOString().slice(0, 10);
    const punchedDate = odDates.find(d => {
      const dStr = String(d).slice(0, 10);
      if (dStr === todayStr && (status?.punchedInAt || status?.isPunchedIn || status?.punchedOutAt || ['PRESENT', 'HALF_DAY', 'OVERTIME'].includes(String(status?.status || '').toUpperCase()))) {
        return true;
      }
      return false;
    });

    if (punchedDate) {
      notifyError(`Attendance already marked for ${String(punchedDate).slice(0, 10)}. Attendance Pre-Approval cannot be applied for a date with existing punch.`);
      return;
    }

    setOdSubmitting(true);
    try {
      const resp = await submitOutdoorDutyRequest({
        dates: odDates,
        visitLocation: odLocation.trim(),
        clientName: odClient.trim() || undefined,
        reason: odReason.trim(),
        remarks: odRemarks.trim() || undefined,
        fromTime: odFromTime.trim() || undefined,
        toTime: odToTime.trim() || undefined
      });
      if (resp?.success) {
        notifySuccess('Outdoor duty request submitted successfully!');
        setOdLocation('');
        setOdClient('');
        setOdReason('');
        setOdRemarks('');
        setOdFromTime('');
        setOdToTime('');
        setOdDates([new Date().toISOString().slice(0, 10)]);
        setOdTab('history');
        loadMyOdRequests();
      } else {
        notifyError(resp?.message || 'Failed to submit request');
      }
    } catch (err) {
      notifyError(err.response?.data?.message || 'Failed to submit outdoor duty request');
    } finally {
      setOdSubmitting(false);
    }
  };

  const handleCancelOdRequest = async (id) => {
    try {
      const resp = await cancelOutdoorDutyRequest(id);
      if (resp?.success) {
        notifySuccess('Request cancelled');
        loadMyOdRequests();
      } else {
        notifyError(resp?.message || 'Failed to cancel');
      }
    } catch (e) {
      notifyError('Failed to cancel request');
    }
  };

  const onPickOdDate = () => {
    if (Platform.OS === 'android' && DateTimePickerAndroid && DateTimePickerAndroid.open) {
      DateTimePickerAndroid.open({
        value: new Date(),
        onChange: (_e, val) => {
          if (val) {
            const dateStr = val.toISOString().slice(0, 10);
            setOdDates(prev => prev.includes(dateStr) ? prev : [...prev, dateStr].sort());
          }
        },
        mode: 'date'
      });
    } else {
      setShowOdDatePicker(true);
    }
  };
  const [cachedShift, setCachedShift] = useState(null);
  const [showLocationDisclosure, setShowLocationDisclosure] = useState(false);
  const [isTeamLeader, setIsTeamLeader] = useState(false);
  const [teamLeaderInfo, setTeamLeaderInfo] = useState(null);
  const pendingPunchInRef = React.useRef(false);

  // Immediately hydrate cached team leader and late approval settings
  useEffect(() => {
    (async () => {
      try {
        const [cached, cachedInfo, cachedLate] = await Promise.all([
          AsyncStorage.getItem('cached_is_team_leader'),
          AsyncStorage.getItem('cached_team_leader_info'),
          AsyncStorage.getItem('cached_late_approval_enabled')
        ]);
        if (cached === 'true') {
          setIsTeamLeader(true);
          if (cachedInfo) {
            try { setTeamLeaderInfo(JSON.parse(cachedInfo)); } catch (_) {}
          }
        }
        if (cachedLate === 'true') {
          setLateApprovalEnabled(true);
        }
      } catch (_) {}
    })();
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        loadLateSettings();
        try {
          const res = await getTeamLeaderStatus();
          if (active && res?.success) {
            if (res.isTeamLeader) {
              setIsTeamLeader(true);
              setTeamLeaderInfo(res);
              AsyncStorage.setItem('cached_is_team_leader', 'true').catch(() => {});
              AsyncStorage.setItem('cached_team_leader_info', JSON.stringify(res)).catch(() => {});
            } else {
              setIsTeamLeader(false);
              setTeamLeaderInfo(null);
              AsyncStorage.setItem('cached_is_team_leader', 'false').catch(() => {});
              AsyncStorage.removeItem('cached_team_leader_info').catch(() => {});
            }
          }
        } catch (_) {
          // On network error or timeout, do NOT reset to false; keep cached status!
        }
      })();
      return () => { active = false; };
    }, [])
  );

  // Immediately hydrate cached status on mount so shift and stats render with 0ms delay
  useEffect(() => {
    let isMounted = true;
    (async () => {
      try {
        const [local, shiftRaw, count] = await Promise.all([
          syncService.getLocalStatus(),
          AsyncStorage.getItem('cached_assigned_shift'),
          syncService.getPendingCount()
        ]);
        if (shiftRaw && isMounted) {
          try { const p = JSON.parse(shiftRaw); if (p) setCachedShift(p); } catch (_) {}
        }
        if (local && isMounted) {
          setStatus(local);
        }
        if (isMounted) setPendingSyncCount(count);
      } catch (err) {
        console.warn('Hydrate local status error:', err);
      }
    })();
    return () => { isMounted = false; };
  }, []);

  const loadStatus = async () => {
    try {
      setRefreshing(true);
      const pendingCount = await syncService.getPendingCount();
      setPendingSyncCount(pendingCount);

      // If status is currently null, immediately display local status
      const local = await syncService.getLocalStatus();
      if (local) {
        setStatus(prev => prev || local);
      }

      const res = await getAttendanceStatus();
      if (res && res.success && res.status) {
        console.log('Attendance status response:', JSON.stringify(res.status, null, 2));
        if (res.status.assignedShift) {
          setCachedShift(res.status.assignedShift);
          AsyncStorage.setItem('cached_assigned_shift', JSON.stringify(res.status.assignedShift)).catch(() => {});
        } else {
          setCachedShift(null);
          AsyncStorage.removeItem('cached_assigned_shift').catch(() => {});
        }
        await syncService.setServerStatus(res.status);
        if (pendingCount === 0) {
          setStatus(res.status);
        } else {
          setStatus(prev => ({
            ...res.status,
            punchedInAt: res.status.punchedInAt || (prev && prev.punchedInAt),
            punchedOutAt: res.status.punchedOutAt || (prev && prev.punchedOutAt),
            isOnBreak: (res.status.isOnBreak !== undefined) ? res.status.isOnBreak : prev?.isOnBreak,
          }));
        }
        syncService.resetNetworkFailed();
      }
    } catch (e) {
      const local = await syncService.getLocalStatus();
      if (local) setStatus(local);
    } finally {
      setRefreshing(false);
    }
  };

  const loadLeaveBalance = async () => {
    try {
      const res = await getMyLeaveCategories();
      if (res?.success) {
        // Find if any paid categories exist (total is not null)
        const paidCats = (res.categories || []).filter(c => c.total !== null && !c.unlimited);
        if (paidCats.length > 0) {
          setHasLeavePolicy(true);
          const totalRemaining = paidCats.reduce((sum, cat) => sum + (Number(cat.remaining) || 0), 0);
          setLeaveBalance(totalRemaining);
        } else {
          setHasLeavePolicy(false);
        }
      }
    } catch (e) {
      console.error('Failed to load leave balance:', e);
    }
  };

  useEffect(() => {
    const loadUser = async () => {
      try {
        const u = await AsyncStorage.getItem('user');
        if (u) setUser(JSON.parse(u));

        // Fetch fresh profile to ensure staffId is present
        const res = await getMyProfile();
        if (res?.success && res.profile) {
          setUser(prev => ({ ...prev, staffId: res.profile.staffId }));
        }
      } catch (e) { }
    };
    loadUser();
    loadStatus();
    loadLeaveBalance();

    const runSyncAndLoad = async () => {
      try {
        await syncService.sync();
      } catch (syncErr) {
        console.error('Periodic sync failed:', syncErr);
      }
      await loadStatus();
      const count = await syncService.getPendingCount();
      setPendingSyncCount(count);
    };

    // Initial sync and count check
    runSyncAndLoad();

    const t = setInterval(runSyncAndLoad, 10000);
    return () => clearInterval(t);
  }, []);


  useEffect(() => {
    let cancelled = false;
    const STORAGE_KEY = 'notif:lastSeenApprovedAt';

    const compute = async () => {
      try {
        const [ap, rj] = await Promise.all([
          listMyLeaveRequests({ status: 'APPROVED' }),
          listMyLeaveRequests({ status: 'REJECTED' }),
        ]);
        const approved = (ap?.leaves || []).map((x) => ({ ...x, _notifStatus: 'APPROVED' }));
        const rejected = (rj?.leaves || []).map((x) => ({ ...x, _notifStatus: 'REJECTED' }));
        const items = [...approved, ...rejected].sort((a, b) => (
          new Date(b.reviewedAt || b.updatedAt || b.createdAt).getTime() - new Date(a.reviewedAt || a.updatedAt || a.createdAt).getTime()
        ));
        if (cancelled) return;
        setNotifLeaves(items);
        // Show total count of approved + rejected, as requested
        setUnseenCount(items.length);
      } catch (e) {
        // ignore fetch errors for badge; optional notify if needed
      }
    };

    compute();
    const intv = setInterval(compute, 60000);
    return () => { cancelled = true; clearInterval(intv); };
  }, []);

  const openNotifications = async () => {
    setNotifOpen(true);
    try {
      // Set last seen to the latest approval timestamp among current items
      const latest = notifLeaves
        .map((it) => new Date(it.reviewedAt || it.updatedAt || it.createdAt).getTime())
        .filter((n) => Number.isFinite(n))
        .sort((a, b) => b - a)[0];
      const toStore = latest ? new Date(latest).toISOString() : new Date().toISOString();
      await AsyncStorage.setItem('notif:lastSeenApprovedAt', toStore);
      // Keep badge showing total count; do not clear on open
    } catch { }
  };

  const onMarkRead = () => {
    setNotifLeaves([]);
    setUnseenCount(0);
    setNotifOpen(false);
  };

  const isOnBreak = !!status?.isOnBreak;
  const workingSeconds = Number(status?.totalDurationSeconds || status?.workingSeconds || 0);
  const breakSeconds = Number(status?.breakSeconds || 0);
  const overtimeSeconds = Number(status?.overtimeSeconds || 0);
  const dayStatus = status?.dayStatus || 'ABSENT';
  const assignedShift = status?.assignedShift || cachedShift || null;
  const isRestricted = !!status?.mobilePunchRestricted;

  const rawShiftSlots = useMemo(() => {
    if (!assignedShift) return [];
    if (Array.isArray(assignedShift.timeSlots)) return assignedShift.timeSlots;
    if (typeof assignedShift.timeSlots === 'string') {
      try { return JSON.parse(assignedShift.timeSlots); } catch (_) { return []; }
    }
    if (Array.isArray(assignedShift.time_slots)) return assignedShift.time_slots;
    if (typeof assignedShift.time_slots === 'string') {
      try { return JSON.parse(assignedShift.time_slots); } catch (_) { return []; }
    }
    return [];
  }, [assignedShift]);

  const isMultiSlot = rawShiftSlots.length > 1;
  const todayPunches = Array.isArray(status?.todayPunches) ? status.todayPunches : [];
  const activePunch = status?.activePunch || null;
  const completedSlotsCount = todayPunches.filter(p => p.status === 'COMPLETED').length;
  const totalSlotsCount = isMultiSlot ? rawShiftSlots.length : 1;

  let canPunchIn = false;
  let canPunchOut = false;
  let punchInText = 'Punch in';
  let punchOutText = 'Punch out';

  if (isMultiSlot) {
    const hasActive = !!activePunch;
    if (hasActive) {
      canPunchIn = false;
      canPunchOut = true;
      const slotNum = activePunch?.slotNumber || activePunch?.punchNumber || (completedSlotsCount + 1);
      punchOutText = `Punch out (Slot ${slotNum})`;
    } else if (completedSlotsCount < totalSlotsCount) {
      canPunchIn = true;
      canPunchOut = false;
      const nextSlot = completedSlotsCount + 1;
      punchInText = `Punch in (Slot ${nextSlot})`;
    } else {
      canPunchIn = false;
      canPunchOut = false;
      punchInText = 'Shift Completed';
    }
  } else {
    // Single Shift (exact original logic)
    canPunchIn = !status?.punchedInAt;
    canPunchOut = !!status?.punchedInAt && !status?.punchedOutAt;
  }

  const shiftLabel = useMemo(() => {
    if (assignedShift) {
      const t = (assignedShift.shiftType || '').toLowerCase();
      if (t === 'open') {
        const mins = Number(assignedShift.workMinutes || 0);
        return `${assignedShift.name || 'Open Shift'} • ${mins} mins`;
      }
      if (isMultiSlot) {
        const slotsStr = rawShiftSlots.map(s => `${(s.startTime || '').slice(0, 5)} - ${(s.endTime || '').slice(0, 5)}`).join(' | ');
        return `${assignedShift.name || 'Shift'} • ${slotsStr}`;
      }
      const start = (assignedShift.startTime || '--:--').slice(0, 5);
      const end = (assignedShift.endTime || '--:--').slice(0, 5);
      return `${assignedShift.name || 'Shift'} • ${start} - ${end}`;
    }
    if (refreshing || (!status && !cachedShift)) {
      return 'Loading shift...';
    }
    return 'General Shift (Active)';
  }, [assignedShift, status, refreshing, cachedShift, isMultiSlot, rawShiftSlots]);

  const hh = Math.floor(workingSeconds / 3600);
  const mm = Math.floor((workingSeconds % 3600) / 60);
  const ss = Math.floor(workingSeconds % 60);

  const formatBreakDuration = (totalSeconds) => {
    const safe = Math.max(0, Math.floor(Number(totalSeconds || 0)));
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    const s = safe % 60;
    if (h > 0) return `${h}h:${m}m:${s}sec`;
    return `${m}m:${s}sec`;
  };

  const breakMmSs = useMemo(() => {
    return formatBreakDuration(breakSeconds);
  }, [breakSeconds]);
  const timeoutLabel = breakMmSs;

  const pickPhoto = async () => {
    console.log('Starting pickPhoto...');

    if (Platform.OS !== 'web') {
      console.log('Requesting camera permissions...');
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      console.log('Camera permission result:', perm);
      if (!perm.granted) {
        notifyInfo('Camera permission is required to capture a photo.');
        return null;
      }
    }

    let result;
    try {
      console.log('Launching camera...');
      if (Platform.OS === 'web') {
        result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.7 });
      } else {
        result = await ImagePicker.launchCameraAsync({ quality: 0.7 });
      }

    } catch (e) {

      try {

        result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.7 });

      } catch (e2) {

        notifyError('Unable to open camera. Please try again.');
        return null;
      }
    }

    if (result.canceled) {
      console.log('User cancelled photo selection');
      return null;
    }

    const asset = result.assets?.[0];
    const uri = asset?.uri || null;
    console.log('Selected photo URI:', uri);
    return uri;
  };

  const handleLocationDisclosureAgree = async () => {
    setShowLocationDisclosure(false);
    
    try {
      console.log('[Location] Disclosure agreed. Requesting foreground permission immediately...');
      const Location = await import('expo-location');
      const { status: fgStatus } = await Location.requestForegroundPermissionsAsync();
      
      if (fgStatus === 'granted') {
        console.log('[Location] Foreground permission granted. Requesting background permission immediately...');
        const { status: bgStatus } = await Location.requestBackgroundPermissionsAsync();
        
        if (bgStatus === 'granted') {
          console.log('[Location] Background permission granted. Starting background tracking...');
          await locationTrackingService.startTracking();
          notifyInfo('Location tracking started for your shift.');
        } else {
          console.warn('[Location] Background permission denied');
          notifyInfo('Background tracking disabled. Foreground check-ins will still work.');
        }
      } else {
        console.warn('[Location] Foreground permission denied');
        notifyInfo('Location permission denied.');
      }
    } catch (e) {
      console.error('[Location] Failed to request location permissions:', e);
    }
    
    // Proceed with punch-in if user initiated it
    if (pendingPunchInRef.current) {
      pendingPunchInRef.current = false;
      await performPunchInActual();
    }
  };

  const handleLocationDisclosureDeny = () => {
    setShowLocationDisclosure(false);
    pendingPunchInRef.current = false;
    notifyInfo('Background tracking disabled. Foreground check-ins will still work.');
  };

  const performPunchInActual = async () => {
    console.log('[PunchIn] Starting punch-in sequence...');
    const uri = null;
    let coords = null;
    setLoading(true);
    try {
      // Capture coordinates with a 6-second timeout and last known position fallback
      try {
        console.log('[PunchIn] Getting active position coordinates...');
        const Location = await import('expo-location');
        
        const loc = await Promise.race([
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Location timeout')), 6000))
        ]).catch(async (err) => {
          console.warn('[PunchIn] getCurrentPositionAsync failed/timed out, trying last known position...', err);
          return await Location.getLastKnownPositionAsync({});
        });

        if (loc && loc.coords) {
          let addr = null;
          try {
            addr = await Promise.race([
              Location.reverseGeocodeAsync({ latitude: loc.coords.latitude, longitude: loc.coords.longitude }),
              new Promise((_, reject) => setTimeout(() => reject(new Error('Geocode timeout')), 3000))
            ]).then(rev => formatAddress(rev?.[0])).catch(() => null);
          } catch (_) { }

          coords = {
            lat: loc.coords.latitude,
            lng: loc.coords.longitude,
            accuracy: loc.coords.accuracy,
            address: addr
          };
        }
      } catch (err) {
        console.warn('[PunchIn] Failed to fetch coordinates, continuing punch-in:', err);
      }

      console.log('[PunchIn] Dispatching punch-in request to backend...');
      const res = await punchInWithPhoto(uri, coords);

      if (res?.success) {
        console.log('[PunchIn] Punch-in successful, reloading status...');
        await loadStatus();
        notifySuccess('Punch-in recorded successfully.');

        // Start location tracking after successful punch-in (permissions are already verified)
        try {
          await locationTrackingService.startTracking();
        } catch (e) {
          console.error('[PunchIn] Failed to start background tracking:', e);
        }

        // Show photo preview
        try {
          setPhotoPreview(uri);
          if (photoTimerId) clearTimeout(photoTimerId);
          const t = setTimeout(() => setPhotoPreview(null), 5000);
          setPhotoTimerId(t);
        } catch (e) { }
      } else {
        notifyError(res?.message || 'Punch-in failed. Please try again.');
      }
    } catch (e) {
      console.log('[PunchIn] Caught error in punch-in:', JSON.stringify(e));
      const errMsg = String(e?.message || '');
      const isOfflineError = !e.response && (
        e.code === 'ERR_NETWORK' || 
        e.code === 'NETWORK_ERROR' || 
        e.code === 'ECONNABORTED' || 
        errMsg.includes('Network Error') || 
        errMsg.includes('Network request failed') ||
        errMsg.includes('timeout')
      );

      console.log('[PunchIn] isOfflineError check resolved to:', isOfflineError);

      if (isOfflineError) {
        try {
          const queued = await syncService.addToQueue({
            type: 'PUNCH_IN',
            data: { photoUri: uri, coords },
          });
          console.log('[PunchIn] addToQueue resolved to:', queued);
          if (queued) {
            if (Platform.OS === 'web') {
              alert('Punch-in saved offline (internet lag). Will sync automatically when online.');
            } else {
              console.log('[PunchIn] Triggering native Alert.alert');
              Alert.alert('Offline Check-in', 'Your punch-in has been saved offline. It will sync automatically when you are back online.');
            }
            setPendingSyncCount(prev => prev + 1);
            await loadStatus();
          } else {
            if (Platform.OS === 'web') {
              alert('Failed to save offline punch-in.');
            } else {
              Alert.alert('Offline Error', 'Failed to save offline punch-in.');
            }
          }
        } catch (innerErr) {
          console.error('[PunchIn] Uncaught queue handling error:', innerErr);
        }
      } else {
        notifyError(e?.response?.data?.message || 'Punch-in failed. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  const onPunchIn = async () => {
    console.log('[PunchIn] User clicked Punch In. Verifying location permission status...');
    try {
      const Location = await import('expo-location');
      const { status: fgStatus } = await Location.getForegroundPermissionsAsync();
      const { status: bgStatus } = await Location.getBackgroundPermissionsAsync();

      if (fgStatus === 'granted' && bgStatus === 'granted') {
        console.log('[PunchIn] Permissions already granted. Triggering check-in...');
        await performPunchInActual();
      } else {
        console.log('[PunchIn] Location permissions missing. Showing prominent disclosure modal first...');
        pendingPunchInRef.current = true;
        setShowLocationDisclosure(true);
      }
    } catch (e) {
      console.error('[PunchIn] Permission verification failed, showing disclosure fallback:', e);
      pendingPunchInRef.current = true;
      setShowLocationDisclosure(true);
    }
  };

  const onPunchOut = async () => {
    console.log('Starting punch-out process...');
    const uri = null;
    // const uri = await pickPhoto();
    // if (!uri) return;

    let coords = null;
    setLoading(true);
    try {
      // Request location permission and capture coordinates with 6-second timeout
      try {
        const Location = await import('expo-location');
        const { status: perm } = await Location.requestForegroundPermissionsAsync();
        if (perm === 'granted') {
          const loc = await Promise.race([
            Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
            new Promise((_, reject) => setTimeout(() => reject(new Error('Location timeout')), 6000))
          ]).catch(async (err) => {
            console.warn('[PunchOut] getCurrentPositionAsync failed/timed out, trying last known position...', err);
            return await Location.getLastKnownPositionAsync({});
          });

          if (loc && loc.coords) {
            let addr = null;
            try {
              addr = await Promise.race([
                Location.reverseGeocodeAsync({ latitude: loc.coords.latitude, longitude: loc.coords.longitude }),
                new Promise((_, reject) => setTimeout(() => reject(new Error('Geocode timeout')), 3000))
              ]).then(rev => formatAddress(rev?.[0])).catch(() => null);
            } catch (_) { }

            coords = {
              lat: loc.coords.latitude,
              lng: loc.coords.longitude,
              accuracy: loc.coords.accuracy,
              address: addr
            };
          }
        }
      } catch (_) { }

      const res = await punchOutWithPhoto(uri, coords);
      if (res?.success) {
        await loadStatus();
        notifySuccess('Punch-out recorded successfully.');

        // Stop location tracking
        try {
          locationTrackingService.stopTracking();
          notifyInfo('Location tracking stopped.');
        } catch (e) {
          console.error('Failed to stop location tracking:', e);
        }

        // Show photo preview
        try {
          setPhotoPreview(uri);
          if (photoTimerId) clearTimeout(photoTimerId);
          const t = setTimeout(() => setPhotoPreview(null), 5000);
          setPhotoTimerId(t);
        } catch (e) { }
      } else {
        notifyError(res?.message || 'Punch-out failed. Please try again.');
      }
    } catch (e) {
      console.log('[PunchOut] Caught error in punch-out:', JSON.stringify(e));
      const errMsg = String(e?.message || '');
      const isOfflineError = !e.response && (
        e.code === 'ERR_NETWORK' || 
        e.code === 'NETWORK_ERROR' || 
        e.code === 'ECONNABORTED' || 
        errMsg.includes('Network Error') || 
        errMsg.includes('Network request failed') ||
        errMsg.includes('timeout')
      );

      console.log('[PunchOut] isOfflineError check resolved to:', isOfflineError);

      if (isOfflineError) {
        try {
          const queued = await syncService.addToQueue({
            type: 'PUNCH_OUT',
            data: { photoUri: uri, coords },
          });
          console.log('[PunchOut] addToQueue resolved to:', queued);
          if (queued) {
            if (Platform.OS === 'web') {
              alert('Punch-out saved offline (internet lag). Will sync automatically when online.');
            } else {
              console.log('[PunchOut] Triggering native Alert.alert');
              Alert.alert('Offline Check-out', 'Your punch-out has been saved offline. It will sync automatically when you are back online.');
            }
            setPendingSyncCount(prev => prev + 1);
            await loadStatus();
          } else {
            if (Platform.OS === 'web') {
              alert('Failed to save offline punch-out.');
            } else {
              Alert.alert('Offline Error', 'Failed to save offline punch-out.');
            }
          }
        } catch (innerErr) {
          console.error('[PunchOut] Uncaught queue handling error:', innerErr);
        }
      } else {
        notifyError(e?.response?.data?.message || 'Punch-out failed. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  const onToggleBreak = async () => {
    setLoading(true);
    try {
      const res = isOnBreak ? await endBreak() : await startBreak();
      if (res?.success) {
        await loadStatus();
        notifySuccess(isOnBreak ? 'Break ended successfully.' : 'Break started successfully.');
      } else {
        notifyError(res?.message || 'Unable to update break status. Please try again.');
      }
    } catch (e) {
      const errMsg = String(e?.message || '');
      const isOfflineError = !e.response && (
        e.code === 'ERR_NETWORK' || 
        e.code === 'NETWORK_ERROR' || 
        e.code === 'ECONNABORTED' || 
        errMsg.includes('Network Error') || 
        errMsg.includes('Network request failed') ||
        errMsg.includes('timeout')
      );

      if (isOfflineError) {
        const type = isOnBreak ? 'END_BREAK' : 'START_BREAK';
        const queued = await syncService.addToQueue({ type, data: {} });
        if (queued) {
          if (Platform.OS === 'web') {
            alert(isOnBreak ? 'Break ended offline. Will sync when online.' : 'Break started offline. Will sync when online.');
          } else {
            Alert.alert(
              'Offline Break Update',
              isOnBreak 
                ? 'Your break-end has been saved offline. It will sync automatically when you are back online.' 
                : 'Your break-start has been saved offline. It will sync automatically when you are back online.'
            );
          }
          setPendingSyncCount(prev => prev + 1);
          await loadStatus();
        }
      } else {
        notifyError(e?.response?.data?.message || 'Unable to update break status. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  const formatClock = (iso) => {
    if (!iso) return '--';
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  };

  const dateLabel = useMemo(() => {
    const iso = status?.date;
    const d = iso ? new Date(`${iso}T00:00:00`) : new Date();
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    const weekday = d.toLocaleDateString(undefined, { weekday: 'long' });
    return `${dd}-${mm}-${yyyy}   ${weekday}`;
  }, [status?.date]);

  const dayStatusLabel = useMemo(() => {
    console.log('Mobile dayStatus:', dayStatus);
    if (dayStatus === 'PRESENT') return 'Present';
    if (dayStatus === 'HALF_DAY') return 'Half day';
    if (dayStatus === 'OVERTIME') return 'Overtime';
    if (dayStatus === 'LEAVE') return 'Leave';
    return 'Absent';
  }, [dayStatus]);

  const statusColor = useMemo(() => {
    if (dayStatus === 'PRESENT') return '#52c41a'; // Green
    if (dayStatus === 'HALF_DAY') return '#faad14'; // Orange
    if (dayStatus === 'OVERTIME') return '#1890ff'; // Blue
    if (dayStatus === 'LEAVE') return '#722ed1'; // Purple
    return '#f5222d'; // Red for Absent
  }, [dayStatus]);

  const overtimeLabel = useMemo(() => {
    if (!overtimeSeconds) return null;
    const h = Math.floor(overtimeSeconds / 3600);
    const m = Math.floor((overtimeSeconds % 3600) / 60);
    if (h > 0) return `${h}h ${m}m overtime`;
    return `${m}m overtime`;
  }, [overtimeSeconds]);

  const formatDate = (d) => {
    if (!d) return '--';
    const dt = new Date(d);
    if (Number.isNaN(dt.getTime())) return '--';
    const dd = String(dt.getDate()).padStart(2, '0');
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const yyyy = dt.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  };

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Attendance</Text>
        <TouchableOpacity style={styles.bellButton} activeOpacity={0.7} onPress={openNotifications}>
          <Image source={require('../assets/bell (2).png')} style={{ width: 18, height: 18 }} />
          {unseenCount > 0 ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{unseenCount > 9 ? '9+' : String(unseenCount)}</Text>
            </View>
          ) : null}
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        {pendingSyncCount > 0 && (
          <View style={styles.syncBanner}>
            <TouchableOpacity 
              style={{ flexDirection: 'row', alignItems: 'center', flex: 1, gap: 8 }}
              activeOpacity={0.8}
              onPress={async () => {
                try {
                  syncService.resetNetworkFailed();
                  await syncService.sync();
                  const count = await syncService.getPendingCount();
                  setPendingSyncCount(count);
                  await loadStatus();
                } catch (_) {}
              }}
            >
              <ActivityIndicator size="small" color="#fff" />
              <Text style={styles.syncText}>Syncing {pendingSyncCount} offline actions... (Tap to retry)</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={async () => {
                await syncService.clearQueue();
                setPendingSyncCount(0);
                await loadStatus();
              }}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={{ paddingHorizontal: 8, paddingVertical: 4 }}
            >
              <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 14 }}>✕</Text>
            </TouchableOpacity>
          </View>
        )}
        {isRestricted && (
          <View style={[styles.syncBanner, { backgroundColor: '#f5222d' }]}>
            <Image source={require('../assets/stoke.png')} style={{ width: 14, height: 14, tintColor: '#fff', transform: [{ rotate: '45deg' }] }} />
            <Text style={styles.syncText}>Mobile punch is currently restricted by Admin.</Text>
          </View>
        )}
        <View style={styles.summaryCard}>
          <View style={styles.dateHeader}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 7, paddingVertical: 7, flexWrap: 'wrap' }}>
              <Image source={require('../assets/cal.png')} style={{ width: 14, height: 14, tintColor: '#ffffff' }} />
              <Text style={styles.dateText}>{dateLabel}</Text>
              <Text style={styles.dateText}>Attendance</Text>
            </View>
          </View>
          <View style={styles.statsBox}>
            <View style={styles.summaryTop}>
              <View>
                <Text style={styles.summaryCaption}>Total</Text>
                <Text style={styles.summaryHeading}>Working Hours</Text>
                {user?.staffId && (
                  <Text style={[styles.summaryCaption, { color: '#125EC9', marginTop: 2 }]}>Staff ID: {user.staffId}</Text>
                )}
                {overtimeLabel ? <Text style={styles.summaryCaption}>{overtimeLabel}</Text> : null}
              </View>
              <View style={styles.summaryRight}>
                <View style={styles.timerClusterRow}>
                  <View style={styles.timerCol}>
                    <View style={styles.timerPill}><Text style={styles.timerText}>{String(hh).padStart(2, '0')}</Text></View>
                    <Text style={styles.timerLabelText}>hr</Text>
                  </View>
                  <View style={styles.timerCol}>
                    <View style={styles.timerPill}><Text style={styles.timerText}>{String(mm).padStart(2, '0')}</Text></View>
                    <Text style={styles.timerLabelText}>min</Text>
                  </View>
                  <View style={styles.timerCol}>
                    <View style={styles.timerPill}><Text style={styles.timerText}>{String(ss).padStart(2, '0')}</Text></View>
                    <Text style={styles.timerLabelText}>sec</Text>
                  </View>
                </View>
              </View>
            </View>
            <View style={styles.row}>
              <View style={styles.col}>
                <Text style={styles.muted}>Shift</Text>
                <Text style={styles.value}>{shiftLabel}</Text>
              </View>
            </View>
            <View style={styles.row}>
              <View style={styles.col}>
                <Text style={styles.muted}>Punch in</Text>
                <Text style={styles.value}>{formatClock(status?.punchedInAt)}</Text>
              </View>
              <View style={styles.col1}>
                <Text style={styles.muted}>Punch out</Text>
                <Text style={styles.value}>{formatClock(status?.punchedOutAt)}</Text>
              </View>
            </View>
            <View style={styles.row}>
              <View style={styles.col2}>
                <Text style={styles.muted}>Break</Text>
                <Text style={styles.value}>{breakMmSs}</Text>
              </View>
              <View style={styles.col3}>
                <Text style={styles.muted}>Leave Balance</Text>
                {hasLeavePolicy ? (
                  <Text style={[styles.value, { color: '#fb8500', fontWeight: 'bold' }]}>{leaveBalance} Days</Text>
                ) : (
                  <Text style={[styles.value, { color: '#f5222d', fontSize: 10, fontWeight: 'bold' }]}>No leave policy assign</Text>
                )}
              </View>
            </View>
          </View>
        </View>

        <View style={styles.grid}>
          <QuickAction title="Leave" icon={require('../assets/leave1.png')} onPress={() => navigation.navigate('Leave')} />
          <QuickAction title="History" icon={require('../assets/leave2.png')} onPress={() => navigation.navigate('History')} />
          <QuickAction title="Calendar" icon={require('../assets/leave3.png')} onPress={() => navigation.navigate('Calendar')} />
          <QuickAction title="Attendance Post Approval" icon={require('../assets/journal-check.png')} onPress={() => navigation.navigate('Calendar', { initialTab: 'regularization' })} />
          <QuickAction title="Attendance Pre Approval" icon={require('../assets/leave1.png')} onPress={() => { loadMyOdRequests(); setShowOutdoorModal(true); }} />
          <QuickAction title="Advance" icon={require('../assets/currency-rupee.png')} onPress={() => navigation.navigate('Advance')} />
          <QuickAction title="QR Punch" icon={require('../assets/tab1.png')} onPress={() => {
            if (status?.qrPunchRestricted) {
              if (Platform.OS === 'web') {
                alert("This feature is disabled for you by your organization");
              } else {
                Alert.alert("Feature Disabled", "This feature is disabled for you by your organization");
              }
            } else if (status?.isQrZoneAssigned === false) {
              if (Platform.OS === 'web') {
                alert("You are not assigned to QR attendance.");
              } else {
                Alert.alert("Access Denied", "You are not assigned to QR attendance.");
              }
            } else {
              const shouldPromptForPunchOut = () => {
                if (status?.punchedInAt && !status?.punchedOutAt) {
                  const punchInTime = new Date(status.punchedInAt).getTime();
                  const now = new Date().getTime();
                  const diffHours = (now - punchInTime) / (1000 * 60 * 60);
                  return diffHours >= 0 && diffHours < 3;
                }
                return false;
              };

              if (shouldPromptForPunchOut()) {
                if (Platform.OS === 'web') {
                  if (window.confirm("Do you Really want to scan ? it will punch out .")) {
                    navigation.navigate('QRScanner');
                  }
                } else {
                  Alert.alert(
                    "Confirm Punch Out",
                    "Do you Really want to scan ? it will punch out .",
                    [
                      { text: "Cancel", style: "cancel" },
                      { text: "OK", onPress: () => navigation.navigate('QRScanner') }
                    ]
                  );
                }
              } else {
                navigation.navigate('QRScanner');
              }
            }
          }} />
          {isTeamLeader && (
            <QuickAction
              title="My Team"
              icon={require('../assets/tab3.png')}
              onPress={() => navigation.navigate('TeamManagement')}
            />
          )}
          {lateApprovalEnabled && (
            <QuickAction
              title="My Late Request"
              icon={require('../assets/journal-check.png')}
              onPress={() => {
                loadMyLateRequests();
                setShowMyLateModal(true);
              }}
            />
          )}
        </View>

        <View style={styles.activityWrap}>
          <Text style={styles.sectionTitle}>Your Activity</Text>
          {isMultiSlot && todayPunches.length > 0 ? (
            todayPunches.map((p, idx) => (
              <View key={String(p.id || idx)} style={{ marginBottom: 8, paddingBottom: 8, borderBottomWidth: idx < todayPunches.length - 1 ? 1 : 0, borderBottomColor: '#f1f5f9' }}>
                <View style={styles.activityRow}>
                  <View style={styles.activityLeft}>
                    <Image source={require('../assets/v2.png')} style={{ width: 14, height: 14 }} />
                    <Text style={styles.activityText}>Slot {p.slotNumber || p.punchNumber || (idx + 1)} Punch in</Text>
                  </View>
                  <Text style={styles.activityTime}>{formatClock(p.punchedInAt)}</Text>
                </View>
                {p.punchedOutAt ? (
                  <View style={[styles.activityRow, { marginTop: 4 }]}>
                    <View style={styles.activityLeft}>
                      <Image source={require('../assets/v2.png')} style={{ width: 14, height: 14 }} />
                      <Text style={styles.activityText}>Slot {p.slotNumber || p.punchNumber || (idx + 1)} Punch out</Text>
                    </View>
                    <Text style={styles.activityTime}>{formatClock(p.punchedOutAt)}</Text>
                  </View>
                ) : null}
              </View>
            ))
          ) : (
            <>
              {status?.punchedInAt ? (
                <View style={styles.activityRow}>
                  <View style={styles.activityLeft}>
                    <Image source={require('../assets/v2.png')} style={{ width: 14, height: 14 }} />
                    <Text style={styles.activityText}>Punch in</Text>
                  </View>
                  <Text style={styles.activityTime}>{formatClock(status?.punchedInAt)}</Text>
                </View>
              ) : null}

              {status?.punchedOutAt ? (
                <View style={styles.activityRow}>
                  <View style={styles.activityLeft}>
                    <Image source={require('../assets/v2.png')} style={{ width: 14, height: 14 }} />
                    <Text style={styles.activityText}>Punch out</Text>
                  </View>
                  <Text style={styles.activityTime}>{formatClock(status?.punchedOutAt)}</Text>
                </View>
              ) : null}

              {!status?.punchedInAt && !status?.punchedOutAt ? (
                <View style={styles.activityRow}>
                  <View style={styles.activityLeft}>
                    <Image source={require('../assets/v2.png')} style={{ width: 14, height: 14 }} />
                    <Text style={styles.activityText}>No activity yet</Text>
                  </View>
                  <Text style={styles.activityTime}>--</Text>
                </View>
              ) : null}
            </>
          )}
        </View>

        {/* spacer removed; bottom padding on ScrollView handles safe space */}
      </ScrollView>

      <View style={styles.footerActions}>
        <TouchableOpacity style={[styles.btnDanger, (!canPunchOut || isRestricted) ? styles.btnDisabled : null]} onPress={onPunchOut} disabled={!canPunchOut || isRestricted || loading}>
          {loading && canPunchOut ? <ActivityIndicator color="#fff" /> : <Text style={[styles.btnDangerText, (!canPunchOut || isRestricted) ? styles.btnDisabledText : null]}>{punchOutText}</Text>}
        </TouchableOpacity>
        <TouchableOpacity style={[styles.btnDisabled, (canPunchIn && !isRestricted) ? styles.btnPrimary : null]} onPress={onPunchIn} disabled={!canPunchIn || isRestricted || loading}>
          {loading && canPunchIn ? <ActivityIndicator color="#fff" /> : <Text style={[styles.btnDisabledText, (canPunchIn && !isRestricted) ? styles.btnPrimaryText : null]}>{punchInText}</Text>}
        </TouchableOpacity>
      </View>

      <View style={styles.rightStack}>
        <View style={styles.timeoutCard}>
          <View>
            <Text style={styles.timeoutLabel}>Timeout</Text>
            <Text style={styles.timeoutValue}>{timeoutLabel}</Text>
          </View>
        </View>
        <TouchableOpacity style={styles.timeoutIconChip} activeOpacity={0.85} onPress={onToggleBreak} disabled={!status?.punchedInAt || !!status?.punchedOutAt || isRestricted || loading}>
          <Image source={require('../assets/cup-hot.png')} style={{ width: 20, height: 20, tintColor: '#ffffff' }} />
        </TouchableOpacity>
      </View>

      <BottomNav navigation={navigation} activeKey="Attendance" />
      {/* Notifications slide-over */}
      <Modal visible={notifOpen} transparent animationType="slide" onRequestClose={() => setNotifOpen(false)}>
        <View style={styles.notifBackdrop}>
          <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={() => setNotifOpen(false)} />
          <SafeAreaView style={styles.notifPanel} edges={['top', 'bottom']}>
            <View style={styles.notifHeader}>
              <Text style={styles.notifTitle}>Notifications</Text>
              <TouchableOpacity onPress={() => setNotifOpen(false)}><Text style={styles.notifClose}>✕</Text></TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={{ paddingBottom: 20 }}>
              {notifLeaves.length === 0 ? (
                <Text style={styles.notifEmpty}>No approved leaves yet.</Text>
              ) : (
                notifLeaves.slice(0, 20).map((lv) => (
                  <View key={String(lv.id)} style={styles.notifItem}>
                    <Text style={[styles.notifItemTitle, lv._notifStatus === 'APPROVED' ? styles.notifApproved : styles.notifRejected]}>
                      {lv._notifStatus === 'APPROVED' ? 'Leave approved' : 'Leave rejected'}
                    </Text>
                    <Text style={styles.notifItemText}>Start: {formatDate(lv.startDate)}  •  End: {formatDate(lv.endDate)}</Text>
                    {lv.reviewedAt ? (
                      <Text style={styles.notifItemMeta}>
                        {lv._notifStatus === 'APPROVED' ? 'Approved' : 'Rejected'} on {new Date(lv.reviewedAt).toLocaleString()}
                      </Text>
                    ) : null}
                  </View>
                ))
              )}
            </ScrollView>
            <View style={{ paddingVertical: 10, borderTopWidth: 1, borderTopColor: '#E5E7EB' }}>
              <TouchableOpacity onPress={onMarkRead} activeOpacity={0.85} style={{ alignSelf: 'flex-end', backgroundColor: '#125EC9', paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8 }}>
                <Text style={{ color: '#fff', fontFamily: 'Inter_600SemiBold' }}>Mark read</Text>
              </TouchableOpacity>
            </View>
          </SafeAreaView>
        </View>
      </Modal>
      {/* Photo preview popup */}
      <Modal visible={!!photoPreview} transparent animationType="fade" onRequestClose={() => setPhotoPreview(null)}>
        <View style={styles.previewBackdrop}>
          <View style={styles.previewCard}>
            <Image source={{ uri: photoPreview || undefined }} style={styles.previewImage} resizeMode="cover" />
            <TouchableOpacity style={styles.previewClose} activeOpacity={0.85} onPress={() => setPhotoPreview(null)}>
              <Text style={styles.previewCloseText}>✕</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Prominent Background Location Disclosure Modal */}
      <Modal
        visible={showLocationDisclosure}
        transparent
        animationType="fade"
        onRequestClose={() => setShowLocationDisclosure(false)}
      >
        <View style={styles.disclosureBackdrop}>
          <View style={styles.disclosureCard}>
            <View style={styles.disclosureIconContainer}>
              <Image
                source={require('../assets/desti.png')}
                style={styles.disclosureIcon}
              />
            </View>
            <Text style={styles.disclosureTitle}>Background Location Access</Text>
            
            <ScrollView style={styles.disclosureScroll} showsVerticalScrollIndicator={false}>
              <Text style={styles.disclosureText}>
                Vetansutra collects location data to enable employee attendance tracking, check-in/check-out verification, and field activity tracking even when the app is closed or not in use.
              </Text>
              
              <View style={styles.disclosureBullet}>
                <Text style={styles.disclosureBulletIcon}>📍</Text>
                <Text style={styles.disclosureBulletText}>
                  <Text style={{ fontWeight: '600', color: '#0F172A' }}>Shift Attendance Tracking:</Text> Automatically track and calculate your working hours and overtime during active shifts.
                </Text>
              </View>

              <View style={styles.disclosureBullet}>
                <Text style={styles.disclosureBulletIcon}>🗺️</Text>
                <Text style={styles.disclosureBulletText}>
                  <Text style={{ fontWeight: '600', color: '#0F172A' }}>Check-in Verification:</Text> Validate employee check-ins and client visits seamlessly.
                </Text>
              </View>

              <View style={styles.disclosureBullet}>
                <Text style={styles.disclosureBulletIcon}>⏱️</Text>
                <Text style={styles.disclosureBulletText}>
                  <Text style={{ fontWeight: '600', color: '#0F172A' }}>Automatic Background Sync:</Text> Keep tracking active <Text style={{ fontWeight: 'bold', color: '#125EC9' }}>even when the app is closed or not in use</Text>.
                </Text>
              </View>

              <Text style={styles.disclosureWarning}>
                To enable background logging, please choose "Allow all the time" in the system settings dialog that follows. You can disable this tracking at any time by punching out.
              </Text>
            </ScrollView>

            <View style={styles.disclosureActions}>
              <TouchableOpacity
                style={styles.disclosureDenyBtn}
                onPress={handleLocationDisclosureDeny}
                activeOpacity={0.8}
              >
                <Text style={styles.disclosureDenyText}>Deny</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.disclosureAgreeBtn}
                onPress={handleLocationDisclosureAgree}
                activeOpacity={0.8}
              >
                <Text style={styles.disclosureAgreeText}>Agree & Continue</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* OUTDOOR DUTY MODAL */}
      <Modal
        visible={showOutdoorModal}
        animationType="slide"
        transparent={false}
        onRequestClose={() => setShowOutdoorModal(false)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: '#F8FAFC' }}>
          {/* Header */}
          <View style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 16,
            paddingVertical: 14,
            backgroundColor: '#FFFFFF',
            borderBottomWidth: 1,
            borderBottomColor: '#E2E8F0'
          }}>
            <View>
              <Text style={{ fontSize: 18, fontWeight: '700', color: '#0F172A' }}>Attendance Pre Approval</Text>
              <Text style={{ fontSize: 12, color: '#64748B' }}>Client visits, tours & external duty</Text>
            </View>
            <TouchableOpacity
              onPress={() => setShowOutdoorModal(false)}
              style={{
                width: 36,
                height: 36,
                borderRadius: 18,
                backgroundColor: '#F1F5F9',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <Text style={{ fontSize: 18, fontWeight: '700', color: '#64748B' }}>✕</Text>
            </TouchableOpacity>
          </View>

          {/* Sub Tabs: Apply vs History */}
          <View style={{
            flexDirection: 'row',
            backgroundColor: '#FFFFFF',
            paddingHorizontal: 16,
            paddingVertical: 8,
            gap: 12,
            borderBottomWidth: 1,
            borderBottomColor: '#E2E8F0'
          }}>
            <TouchableOpacity
              style={{
                flex: 1,
                paddingVertical: 10,
                borderRadius: 10,
                alignItems: 'center',
                backgroundColor: odTab === 'apply' ? '#0D9488' : '#F1F5F9'
              }}
              onPress={() => setOdTab('apply')}
            >
              <Text style={{
                fontSize: 13,
                fontWeight: '600',
                color: odTab === 'apply' ? '#FFFFFF' : '#475569'
              }}>
                Apply Request
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={{
                flex: 1,
                paddingVertical: 10,
                borderRadius: 10,
                alignItems: 'center',
                backgroundColor: odTab === 'history' ? '#0D9488' : '#F1F5F9'
              }}
              onPress={() => { setOdTab('history'); loadMyOdRequests(); }}
            >
              <Text style={{
                fontSize: 13,
                fontWeight: '600',
                color: odTab === 'history' ? '#FFFFFF' : '#475569'
              }}>
                My Requests ({myOdList.length})
              </Text>
            </TouchableOpacity>
          </View>

          {odTab === 'apply' ? (
            <ScrollView style={{ flex: 1, padding: 16 }} contentContainerStyle={{ paddingBottom: 50 }}>
              {/* Selected Dates Section */}
              <View style={{ marginBottom: 16 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: '#1E293B', marginBottom: 6 }}>
                  Request Date(s) *
                </Text>
                <Text style={{ fontSize: 11, color: '#64748B', marginBottom: 8 }}>
                  You can select multiple dates (e.g. 6-7 dates for tours or visits)
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                  {odDates.map((d) => (
                    <View
                      key={d}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        backgroundColor: '#E0F2FE',
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: '#BAE6FD'
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '600', color: '#0369A1', marginRight: 6 }}>{d}</Text>
                      {odDates.length > 1 && (
                        <TouchableOpacity onPress={() => setOdDates(prev => prev.filter(x => x !== d))}>
                          <Text style={{ fontSize: 13, color: '#0369A1', fontWeight: 'bold' }}>×</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  ))}
                  <TouchableOpacity
                    onPress={onPickOdDate}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: '#0D9488',
                      borderStyle: 'dashed',
                      backgroundColor: '#F0FDFA'
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '600', color: '#0D9488' }}>+ Add Date</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Location Input */}
              <View style={{ marginBottom: 14 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: '#1E293B', marginBottom: 6 }}>
                  Visit Location *
                </Text>
                <TextInput
                  style={{
                    backgroundColor: '#FFFFFF',
                    borderWidth: 1,
                    borderColor: '#CBD5E1',
                    borderRadius: 10,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    fontSize: 14,
                    color: '#0F172A'
                  }}
                  placeholder="e.g. Head Office / Client Site / Noida Sector 62"
                  placeholderTextColor="#94A3B8"
                  value={odLocation}
                  onChangeText={setOdLocation}
                />
              </View>

              {/* Client Name Input */}
              <View style={{ marginBottom: 14 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: '#1E293B', marginBottom: 6 }}>
                  Client / Company Name (Optional)
                </Text>
                <TextInput
                  style={{
                    backgroundColor: '#FFFFFF',
                    borderWidth: 1,
                    borderColor: '#CBD5E1',
                    borderRadius: 10,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    fontSize: 14,
                    color: '#0F172A'
                  }}
                  placeholder="e.g. ABC Technologies Ltd"
                  placeholderTextColor="#94A3B8"
                  value={odClient}
                  onChangeText={setOdClient}
                />
              </View>

              {/* Timings row */}
              <View style={{ flexDirection: 'row', gap: 12, marginBottom: 14 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: '#1E293B', marginBottom: 6 }}>
                    From Time (Optional)
                  </Text>
                  <TextInput
                    style={{
                      backgroundColor: '#FFFFFF',
                      borderWidth: 1,
                      borderColor: '#CBD5E1',
                      borderRadius: 10,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      fontSize: 14,
                      color: '#0F172A'
                    }}
                    placeholder="e.g. 10:00 AM"
                    placeholderTextColor="#94A3B8"
                    value={odFromTime}
                    onChangeText={setOdFromTime}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: '#1E293B', marginBottom: 6 }}>
                    To Time (Optional)
                  </Text>
                  <TextInput
                    style={{
                      backgroundColor: '#FFFFFF',
                      borderWidth: 1,
                      borderColor: '#CBD5E1',
                      borderRadius: 10,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      fontSize: 14,
                      color: '#0F172A'
                    }}
                    placeholder="e.g. 06:00 PM"
                    placeholderTextColor="#94A3B8"
                    value={odToTime}
                    onChangeText={setOdToTime}
                  />
                </View>
              </View>

              {/* Reason Input */}
              <View style={{ marginBottom: 14 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: '#1E293B', marginBottom: 6 }}>
                  Reason for Outdoor Duty *
                </Text>
                <TextInput
                  style={{
                    backgroundColor: '#FFFFFF',
                    borderWidth: 1,
                    borderColor: '#CBD5E1',
                    borderRadius: 10,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    fontSize: 14,
                    color: '#0F172A'
                  }}
                  placeholder="e.g. Client meeting / Site inspection / Audit"
                  placeholderTextColor="#94A3B8"
                  value={odReason}
                  onChangeText={setOdReason}
                />
              </View>

              {/* Remarks Input */}
              <View style={{ marginBottom: 20 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: '#1E293B', marginBottom: 6 }}>
                  Remarks (Optional)
                </Text>
                <TextInput
                  style={{
                    backgroundColor: '#FFFFFF',
                    borderWidth: 1,
                    borderColor: '#CBD5E1',
                    borderRadius: 10,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    fontSize: 14,
                    color: '#0F172A',
                    minHeight: 60,
                    textAlignVertical: 'top'
                  }}
                  multiline
                  placeholder="Any additional notes or instructions"
                  placeholderTextColor="#94A3B8"
                  value={odRemarks}
                  onChangeText={setOdRemarks}
                />
              </View>

              {/* Submit Button */}
              <TouchableOpacity
                onPress={handleSubmittingOutdoor}
                disabled={odSubmitting}
                style={{
                  backgroundColor: '#0D9488',
                  paddingVertical: 14,
                  borderRadius: 12,
                  alignItems: 'center',
                  justifyContent: 'center',
                  shadowColor: '#0D9488',
                  shadowOffset: { width: 0, height: 2 },
                  shadowOpacity: 0.2,
                  shadowRadius: 4,
                  elevation: 2
                }}
              >
                {odSubmitting ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={{ fontSize: 15, fontWeight: '700', color: '#FFFFFF' }}>Submit OD Request</Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          ) : (
            <ScrollView
              style={{ flex: 1, padding: 16 }}
              refreshControl={<RefreshControl refreshing={myOdLoading} onRefresh={loadMyOdRequests} />}
              contentContainerStyle={{ paddingBottom: 50 }}
            >
              {myOdLoading && myOdList.length === 0 ? (
                <View style={{ padding: 40, alignItems: 'center' }}>
                  <ActivityIndicator size="large" color="#0D9488" />
                  <Text style={{ marginTop: 10, color: '#64748B' }}>Loading requests...</Text>
                </View>
              ) : myOdList.length === 0 ? (
                <View style={{ padding: 40, alignItems: 'center' }}>
                  <Text style={{ fontSize: 16, fontWeight: '600', color: '#64748B' }}>No requests submitted yet</Text>
                  <Text style={{ fontSize: 13, color: '#94A3B8', marginTop: 4 }}>
                    Use the 'Apply Request' tab to submit an outdoor duty request.
                  </Text>
                </View>
              ) : (
                myOdList.map((item) => {
                  const isApproved = item.status === 'APPROVED';
                  const isRejected = item.status === 'REJECTED';
                  const badgeBg = isApproved ? '#DCFCE7' : (isRejected ? '#FEE2E2' : '#FEF3C7');
                  const badgeColor = isApproved ? '#15803D' : (isRejected ? '#B91C1C' : '#B45309');

                  return (
                    <View
                      key={item.id}
                      style={{
                        backgroundColor: '#FFFFFF',
                        borderRadius: 12,
                        padding: 14,
                        marginBottom: 12,
                        borderWidth: 1,
                        borderColor: '#E2E8F0',
                        shadowColor: '#000',
                        shadowOffset: { width: 0, height: 1 },
                        shadowOpacity: 0.05,
                        shadowRadius: 2,
                        elevation: 1
                      }}
                    >
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                        <Text style={{ fontSize: 14, fontWeight: '700', color: '#0F172A' }}>📅 {item.date}</Text>
                        <View style={{
                          backgroundColor: badgeBg,
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          borderRadius: 6
                        }}>
                          <Text style={{ fontSize: 11, fontWeight: '700', color: badgeColor }}>{item.status}</Text>
                        </View>
                      </View>

                      <View style={{ marginBottom: 4 }}>
                        <Text style={{ fontSize: 13, fontWeight: '600', color: '#0D9488' }}>📍 {item.visitLocation}</Text>
                        {item.clientName ? (
                          <Text style={{ fontSize: 12, color: '#2563EB', marginTop: 2 }}>Client: {item.clientName}</Text>
                        ) : null}
                      </View>

                      <Text style={{ fontSize: 12, color: '#334155', marginTop: 2 }}>
                        Reason: <Text style={{ fontWeight: '500' }}>{item.reason}</Text>
                      </Text>

                      {(item.fromTime || item.toTime) && (
                        <Text style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>
                          Timing: {item.fromTime || ''} - {item.toTime || ''}
                        </Text>
                      )}

                      {item.rejectionReason && (
                        <Text style={{ fontSize: 11, color: '#EF4444', marginTop: 4, fontStyle: 'italic' }}>
                          Reason: {item.rejectionReason}
                        </Text>
                      )}

                      {item.status === 'PENDING' && (
                        <TouchableOpacity
                          onPress={() => handleCancelOdRequest(item.id)}
                          style={{
                            alignSelf: 'flex-end',
                            marginTop: 8,
                            paddingHorizontal: 12,
                            paddingVertical: 4,
                            borderRadius: 6,
                            backgroundColor: '#FEE2E2'
                          }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '600', color: '#DC2626' }}>Cancel Request</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  );
                })
              )}
            </ScrollView>
          )}

          {showOdDatePicker && (
            <DateTimePicker
              value={new Date()}
              mode="date"
              display="default"
              onChange={(_e, val) => {
                setShowOdDatePicker(false);
                if (val) {
                  const ds = val.toISOString().slice(0, 10);
                  setOdDates(prev => prev.includes(ds) ? prev : [...prev, ds].sort());
                }
              }}
            />
          )}
        </SafeAreaView>
      </Modal>

      {/* MODAL: My Late Punch Requests */}
      <Modal
        visible={showMyLateModal}
        animationType="slide"
        onRequestClose={() => setShowMyLateModal(false)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: '#F8FAFC' }}>
          {/* Header */}
          <View style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 16,
            paddingVertical: 14,
            backgroundColor: '#FFFFFF',
            borderBottomWidth: 1,
            borderBottomColor: '#E2E8F0'
          }}>
            <View>
              <Text style={{ fontSize: 18, fontWeight: '700', color: '#0F172A' }}>My Late Requests</Text>
              <Text style={{ fontSize: 12, color: '#64748B' }}>Late punch-in approval status & history</Text>
            </View>
            <TouchableOpacity
              onPress={() => setShowMyLateModal(false)}
              style={{
                width: 32,
                height: 32,
                borderRadius: 16,
                backgroundColor: '#F1F5F9',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <Text style={{ fontSize: 16, color: '#64748B', fontWeight: 'bold' }}>✕</Text>
            </TouchableOpacity>
          </View>

          {/* Filter Bar */}
          <View style={{
            flexDirection: 'row',
            backgroundColor: '#FFFFFF',
            paddingHorizontal: 12,
            paddingVertical: 10,
            borderBottomWidth: 1,
            borderBottomColor: '#E2E8F0',
            gap: 8
          }}>
            {['ALL', 'PENDING', 'APPROVED', 'REJECTED'].map((st) => {
              const active = myLateFilter === st;
              const count = st === 'ALL'
                ? myLateRequests.length
                : myLateRequests.filter(r => r.status === st).length;
              return (
                <TouchableOpacity
                  key={st}
                  onPress={() => setMyLateFilter(st)}
                  style={{
                    paddingVertical: 6,
                    paddingHorizontal: 12,
                    borderRadius: 20,
                    backgroundColor: active ? '#0F3B8C' : '#F1F5F9'
                  }}
                >
                  <Text style={{
                    fontSize: 12,
                    fontWeight: '600',
                    color: active ? '#FFFFFF' : '#475569'
                  }}>
                    {st === 'ALL' ? 'All' : st.charAt(0) + st.slice(1).toLowerCase()} ({count})
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* List */}
          <ScrollView
            style={{ flex: 1, padding: 14 }}
            refreshControl={
              <RefreshControl refreshing={myLateLoading} onRefresh={loadMyLateRequests} />
            }
          >
            {myLateLoading && myLateRequests.length === 0 ? (
              <ActivityIndicator color="#0F3B8C" style={{ marginTop: 40 }} />
            ) : myLateRequests.filter(r => myLateFilter === 'ALL' || r.status === myLateFilter).length === 0 ? (
              <View style={{ alignItems: 'center', marginTop: 60 }}>
                <Text style={{ fontSize: 14, color: '#94A3B8' }}>No late punch requests found.</Text>
              </View>
            ) : (
              myLateRequests
                .filter(r => myLateFilter === 'ALL' || r.status === myLateFilter)
                .map((item) => {
                  const isApproved = item.status === 'APPROVED';
                  const isRejected = item.status === 'REJECTED';
                  const isPending = item.status === 'PENDING';
                  const statusBg = isApproved ? '#DEF7EC' : (isRejected ? '#FDE8E8' : '#FEF3C7');
                  const statusText = isApproved ? '#03543F' : (isRejected ? '#9B1C1C' : '#92400E');
                  const reviewerName = item.reviewer?.profile?.name || item.reviewer?.name || (item.reviewedBy ? 'Admin' : null);

                  return (
                    <View
                      key={item.id}
                      style={{
                        backgroundColor: '#FFFFFF',
                        borderRadius: 12,
                        padding: 14,
                        marginBottom: 12,
                        borderWidth: 1,
                        borderColor: '#E2E8F0',
                        shadowColor: '#000',
                        shadowOpacity: 0.04,
                        shadowRadius: 4,
                        elevation: 2
                      }}
                    >
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={{ fontSize: 15, fontWeight: '700', color: '#0F172A' }}>
                          📅 {item.date}
                        </Text>
                        <View style={{
                          backgroundColor: statusBg,
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          borderRadius: 6
                        }}>
                          <Text style={{ fontSize: 11, fontWeight: '700', color: statusText }}>
                            {item.status}
                          </Text>
                        </View>
                      </View>

                      <View style={{
                        marginTop: 10,
                        backgroundColor: '#F8FAFC',
                        borderRadius: 8,
                        padding: 10,
                        gap: 4
                      }}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                          <Text style={{ fontSize: 12, color: '#64748B' }}>Shift Start:</Text>
                          <Text style={{ fontSize: 12, fontWeight: '600', color: '#1E293B' }}>{item.shiftStartTime || '--:--'}</Text>
                        </View>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                          <Text style={{ fontSize: 12, color: '#64748B' }}>Punched In:</Text>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: '#DC2626' }}>
                            {item.punchedInAt ? new Date(item.punchedInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '--:--'}
                          </Text>
                        </View>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                          <Text style={{ fontSize: 12, color: '#64748B' }}>Late By:</Text>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: '#DC2626' }}>
                            {item.lateMinutes} mins
                          </Text>
                        </View>
                      </View>

                      {item.isWaived ? (
                        <View style={{
                          alignSelf: 'flex-start',
                          backgroundColor: '#E0F2FE',
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          borderRadius: 4,
                          marginTop: 8
                        }}>
                          <Text style={{ fontSize: 11, fontWeight: '700', color: '#0284C7' }}>
                            ✓ Late Waived Off
                          </Text>
                        </View>
                      ) : null}

                      {!isPending ? (
                        <View style={{ marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#F1F5F9' }}>
                          <Text style={{ fontSize: 12, fontWeight: '600', color: isApproved ? '#059669' : '#DC2626' }}>
                            {isApproved ? '✓ Approved by ' : '✕ Rejected by '}
                            <Text style={{ color: '#0F172A', fontWeight: '700' }}>
                              {reviewerName || (isApproved ? 'Approved' : 'Rejected')}
                            </Text>
                          </Text>
                          {item.reviewedAt ? (
                            <Text style={{ fontSize: 11, color: '#64748B', marginTop: 1 }}>
                              {new Date(item.reviewedAt).toLocaleDateString()}
                            </Text>
                          ) : null}
                          {item.adminRemarks ? (
                            <Text style={{ fontSize: 11, color: '#475569', fontStyle: 'italic', marginTop: 2 }}>
                              "{item.adminRemarks}"
                            </Text>
                          ) : null}
                        </View>
                      ) : (
                        <Text style={{ fontSize: 11, color: '#D97706', marginTop: 8, fontStyle: 'italic' }}>
                          ⏳ Awaiting HR / TL review
                        </Text>
                      )}
                    </View>
                  );
                })
            )}
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

function QuickAction({ title, icon, onPress }) {
  return (
    <TouchableOpacity style={styles.action} onPress={onPress} activeOpacity={0.85}>
      <View style={styles.actionLeft}>
        <Image source={icon} style={{ width: 18, height: 18 }} />
        <View style={styles.actionLabelRow}>
          <Text style={styles.actionText} numberOfLines={2}>{title}</Text>
        </View>
      </View>
      <Image source={require('../assets/stoke.png')} style={{ width: 12, height: 12, tintColor: '#125EC9' }} />
    </TouchableOpacity>
  );
}

// legacy BottomBar/BarItem removed in favor of shared BottomNav

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  syncBanner: {
    backgroundColor: '#faad14',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginBottom: 10,
    marginTop: 10
  },
  syncText: {
    color: '#fff',
    fontFamily: 'Inter_500Medium',
    fontSize: 12,
  },
  // Notifications slide-over styles
  notifBackdrop: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  notifPanel: {
    width: '78%',
    maxWidth: 360,
    backgroundColor: '#fff',
    borderTopLeftRadius: 16,
    borderBottomLeftRadius: 16,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 10,
    alignSelf: 'stretch',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 12,
  },
  notifHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  notifTitle: {
    fontSize: 16,
    color: '#111827',
    fontFamily: 'Inter_600SemiBold',
  },
  notifClose: {
    fontSize: 18,
    color: '#6B7280',
  },
  notifEmpty: {
    color: '#6B7280',
    fontFamily: 'Inter_400Regular',
    textAlign: 'center',
    marginTop: 12,
  },
  notifItem: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
    backgroundColor: '#F9FAFB',
  },
  notifItemTitle: {
    fontFamily: 'Inter_600SemiBold',
    color: '#111827',
    marginBottom: 6,
  },
  notifItemText: {
    fontFamily: 'Inter_500Medium',
    color: '#374151',
  },
  notifItemMeta: {
    fontFamily: 'Inter_400Regular',
    color: '#6B7280',
    marginTop: 6,
    fontSize: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 30,
    paddingBottom: 30,
    marginLeft: 5,
    marginRight: 5,
    borderBottomWidth: 1,
    borderBottomColor: '#B3B3B3',
    backgroundColor: '#ffffff',
    // shadow similar to: y:7, blur:6, spread:-6
    shadowColor: '#000',
    // shadowOffset: { width: 0, height: 7 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 6,
  },
  headerTitle: {
    fontSize: 18,
    color: '#125EC9',
    fontFamily: 'Inter_600SemiBold',
  },
  bellButton: {
    padding: 6,
    position: 'relative',
  },
  badge: {
    position: 'absolute',
    top: 0,
    right: 0,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 3,
    backgroundColor: '#EF4444',
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  badgeText: {
    color: '#fff',
    fontSize: 10,
    lineHeight: 12,
    fontFamily: 'Inter_600SemiBold',
  },
  bellEmoji: {
    fontSize: 18,
    lineHeight: 18,
  },
  scroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingBottom: 200,
  },
  summaryCard: {
    backgroundColor: '#F8FAFF',
    borderColor: '#2E6ADB',
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    // Shadow to match: box-shadow: 0px 11px 10.7px -7px #00000040
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 11 },
    shadowOpacity: 0.25,
    shadowRadius: 10.7,
    elevation: 10,
    overflow: 'visible',
    position: 'relative',
    marginTop: 25
  },
  dateHeader: {
    backgroundColor: '#184181',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    position: 'absolute',
    left: 0,
    right: 0,
    top: -15,
    zIndex: 2,

  },
  dateText: {
    color: '#ffffff',
    fontFamily: 'Inter_600SemiBold',
    fontSize: 12,
  },
  timerGroup: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    gap: 0,
  },
  timerCluster: {
    width: 100,
  },
  timerPill: {
    backgroundColor: '#223151',
    borderRadius: 6,
    width: 26,
    height: 26,
    paddingHorizontal: 0,
    paddingVertical: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timerText: {
    color: '#ffffff',
    fontFamily: 'Inter_600SemiBold',
    fontSize: 12,
  },
  timerLabels: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    marginTop: 3,
    width: 90,
  },
  timerLabelText: {
    color: '#223151',
    fontFamily: 'Inter_600SemiBold',
    fontSize: 10,
    width: 26,
    textAlign: 'center',
  },
  // column layout for hr/min/sec
  timerClusterRow: {
    flexDirection: 'row',
    width: 90,
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  timerCol: {
    width: 26,
    alignItems: 'center',
  },
  statsBox: {
    // backgroundColor: '#ffffff',
    // borderColor: '#D9E6FF',
    // borderWidth: 1,
    borderRadius: 12,
    // padding: 12,
    marginTop: 10,
    paddingTop: 12,
    paddingBottom: 12
  },
  summaryTop: {
    backgroundColor: '#F3F7FF',
    // borderRadius: 8,
    paddingVertical: 6,
    // paddingHorizontal: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    borderBottomColor: "#AAAAAA",
    borderBottomWidth: 1
  },
  summaryRight: {
    marginLeft: 12,
    alignItems: 'flex-end',
    width: 90,
  },
  summaryCaption: {
    color: '#525252',
    fontFamily: 'Inter_600SemiBold',
    fontSize: 12,
    marginBottom: 2,
  },
  summaryHeading: {
    color: '#525252',
    fontFamily: 'Inter_600SemiBold',
    fontSize: 14,
  },
  summaryValue: {
    color: '#125EC9',
    fontFamily: 'Inter_600SemiBold',
    fontSize: 12,
  },
  row: {
    flexDirection: 'row',
    // gap: 16,
    // paddingTop:8
  },
  col: {
    flex: 1,
    // borderWidth: 1,
    // borderColor: '#E6EEFF',
    // borderRadius: 10,
    paddingVertical: 10,
    marginTop: 10,
    borderRightColor: "#AAAAAA",
    borderRightWidth: 1,
    borderBottomColor: "#AAAAAA",
    borderBottomWidth: 1,
    paddingHorizontal: 12,
  },
  col1: {
    flex: 1,
    // borderWidth: 1,
    // borderColor: '#E6EEFF',
    // borderRadius: 10,
    paddingVertical: 10,
    marginTop: 10,
    borderBottomColor: "#AAAAAA",
    borderBottomWidth: 1,
    paddingHorizontal: 12,
  },
  col2: {
    flex: 1,
    // borderWidth: 1,
    // borderColor: '#E6EEFF',
    // borderRadius: 10,
    paddingVertical: 10,
    borderRightColor: "#AAAAAA",
    borderRightWidth: 1,
    paddingHorizontal: 12,
  },
  col3: {
    flex: 1,
    // borderWidth: 1,
    // borderColor: '#E6EEFF',
    // borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  muted: {
    color: '#525252',
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
    marginBottom: 6,
  },
  value: {
    color: '#454545',
    fontFamily: 'Inter_600SemiBold',
    fontSize: 18,
  },
  teamLeaderBanner: {
    backgroundColor: '#0F3B8C',
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#0F3B8C',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 4,
  },
  teamLeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  teamLeaderIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  teamLeaderTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontFamily: 'Inter_700Bold',
  },
  teamLeaderBadge: {
    backgroundColor: '#38BDF8',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    marginLeft: 6,
  },
  teamLeaderBadgeText: {
    color: '#0F172A',
    fontSize: 9,
    fontFamily: 'Inter_700Bold',
    letterSpacing: 0.5,
  },
  teamLeaderSub: {
    color: '#BAE6FD',
    fontSize: 11,
    fontFamily: 'Inter_400Regular',
    marginTop: 2,
  },
  teamLeaderArrowCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
  },
  teamLeaderArrow: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  action: {
    width: '48%',
    borderWidth: 1,
    borderColor: '#125EC9',
    backgroundColor: '#F8FAFF',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingTop: 8,
    height: 70,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 0,
  },
  actionLeft: {
    alignItems: 'flex-start',
    justifyContent: 'center',
    flexDirection: 'column',
    gap: 3,
    flex: 1,
    marginRight: 4,
  },
  actionLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  actionText: {
    color: '#125EC9',
    fontFamily: 'Inter_500Medium',
    fontSize: 11.5,
    lineHeight: 14,
    marginTop: 2,
  },
  // bottom bar styles replaced by shared BottomNav
  activityWrap: {
    paddingTop: 8,
  },
  sectionTitle: {
    color: '#454545',
    fontFamily: 'Inter_500Medium',
    marginBottom: 15,
    marginTop: 25
  },
  activityRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#B3B3B3',
  },
  activityLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  activityText: {
    color: '#616161',
    fontFamily: 'Inter_500Medium',
    fontSize: 16
  },
  activityTime: {
    color: '#616161',
    fontFamily: 'Inter_500Medium',
    fontSize: 16
  },
  footerActions: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 150,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    zIndex: 5,
  },
  btnDanger: {
    flex: 1,
    backgroundColor: '#F24E43',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  btnDangerText: {
    color: '#ffffff',
    fontFamily: 'Inter_600SemiBold',
  },
  btnDisabled: {
    flex: 1,
    backgroundColor: '#E5E7EB',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  btnPrimary: {
    backgroundColor: '#FF4747',
  },
  btnDisabledText: {
    color: '#BFBFBF',
    fontFamily: 'Inter_600SemiBold',
  },
  btnPrimaryText: {
    color: '#ffffff',
  },
  timeChip: {},
  timeChipText: {},
  rightStack: {
    position: 'absolute',
    right: 16,
    bottom: 80,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    zIndex: 7,
  },
  timeoutCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#125EC9',
    borderRadius: 30,
    paddingHorizontal: 40,
    paddingVertical: 12,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 6,
  },
  timeoutLabel: {
    color: '#FFFFFF',
    fontFamily: 'Inter_500Medium',
    fontSize: 10,
    marginBottom: 0,
  },
  timeoutValue: {
    color: '#FFFFFF',
    fontFamily: 'Inter_600SemiBold',
    fontSize: 18,
  },
  timeoutIconWrap: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#0B2F6E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  timeoutIconChip: {
    width: 60,
    height: 60,
    borderRadius: 50,
    backgroundColor: '#125EC9',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 6,
  },
  previewBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  previewCard: {
    width: '90%',
    maxWidth: 340,
    backgroundColor: '#fff',
    borderRadius: 12,
    overflow: 'hidden',
    position: 'relative',
  },
  previewImage: {
    width: '100%',
    height: 360,
    backgroundColor: '#E5E7EB',
  },
  previewClose: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  previewCloseText: { color: '#fff', fontSize: 16, fontFamily: 'Inter_600SemiBold' },
  notifApproved: { color: '#065F46' },
  notifRejected: { color: '#B91C1C' },
  disclosureBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  disclosureCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 24,
    width: '100%',
    maxWidth: 340,
    maxHeight: '80%',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 8,
    alignItems: 'center',
  },
  disclosureIconContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#EFF6FF',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  disclosureIcon: {
    width: 32,
    height: 32,
    tintColor: '#125EC9',
  },
  disclosureTitle: {
    fontSize: 18,
    fontFamily: 'Inter_600SemiBold',
    color: '#0F172A',
    textAlign: 'center',
    marginBottom: 16,
  },
  disclosureScroll: {
    width: '100%',
    marginBottom: 20,
  },
  disclosureText: {
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
    color: '#475569',
    lineHeight: 20,
    marginBottom: 12,
  },
  disclosureBullet: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 10,
    paddingRight: 8,
  },
  disclosureBulletIcon: {
    fontSize: 14,
    marginRight: 8,
    marginTop: 2,
  },
  disclosureBulletText: {
    flex: 1,
    fontSize: 13,
    fontFamily: 'Inter_400Regular',
    color: '#334155',
    lineHeight: 18,
  },
  disclosureWarning: {
    fontSize: 12,
    fontFamily: 'Inter_400Regular',
    color: '#64748B',
    lineHeight: 16,
    marginTop: 12,
    fontStyle: 'italic',
  },
  disclosureActions: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 16,
  },
  disclosureDenyBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  disclosureDenyText: {
    color: '#64748B',
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
  },
  disclosureAgreeBtn: {
    flex: 2,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#125EC9',
  },
  disclosureAgreeText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
  },
});
