import React, { useState, useEffect } from 'react';
import {
  SafeAreaView, View, Text, StyleSheet, TouchableOpacity,
  Image, FlatList, Modal, TextInput, ActivityIndicator, Alert, ScrollView, RefreshControl,
  KeyboardAvoidingView, Platform, Pressable, Linking
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import CustomDatePicker from '../components/CustomDatePicker';
import { API_BASE_URL, listMyActivities, createActivity, updateActivity, updateActivityStatus, listAllStaff, transferActivity, listActivityTitles, createActivityTitle, createBulkActivities } from '../config/api';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { notifySuccess, notifyError } from '../utils/notify';
import dayjs from 'dayjs';

const STATUS_OPTIONS = [
  { label: 'All', value: 'ALL', color: '#1E293B', bg: '#F1F5F9' },
  { label: 'Due', value: 'DUE', color: '#DC2626', bg: '#FEE2E2' },
  { label: 'Schedule', value: 'SCHEDULE', color: '#6B7280', bg: '#F3F4F6' },
  { label: 'In Progress', value: 'IN_PROGRESS', color: '#125EC9', bg: '#EBF3FF' },
  { label: 'Review', value: 'REVIEW', color: '#D97706', bg: '#FFFBEB' },
  { label: 'Done', value: 'DONE', color: '#059669', bg: '#ECFDF5' },
];

const getOverdueStatus = (item) => {
  if (!item || item.status === 'DONE') return null;
  const itemDate = item.date || item.turnAroundDate;
  if (!itemDate) return null;

  try {
    const today = new Date().toISOString().split('T')[0];

    if (itemDate < today) return 'OVERDUE';

    if (itemDate === today && item.turnAroundTime) {
      const parts = String(item.turnAroundTime).trim().split(' ');
      if (parts.length === 2) {
        const [time, period] = parts;
        let [hours, minutes] = time.split(':').map(Number);
        if (period.toUpperCase() === 'PM' && hours < 12) hours += 12;
        if (period.toUpperCase() === 'AM' && hours === 12) hours = 0;

        const targetDate = new Date(itemDate);
        targetDate.setHours(hours, minutes, 0, 0);

        if (new Date() > targetDate) return 'DUE';
      }
    }
    return null;
  } catch (e) {
    return null;
  }
};

export default function ActivityScreen({ navigation }) {
  const [activities, setActivities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newRemarks, setNewRemarks] = useState('');
  const [newTAT, setNewTAT] = useState(''); // Turn Around Time
  const [newTAD, setNewTAD] = useState(null); // Turn Around Date
  const [showTATPicker, setShowTATPicker] = useState(false);
  const [showTADPicker, setShowTADPicker] = useState(false);
  const [filterTab, setFilterTab] = useState('ALL');
  const [scopeFilter, setScopeFilter] = useState('TODAY'); // 'TODAY' | 'RANGE'
  const [rangeMode, setRangeMode] = useState('MONTH'); // 'MONTH' | 'WEEK' | 'MULTI_MONTH' | 'CUSTOM'
  const [rangeAnchorDate, setRangeAnchorDate] = useState(dayjs());
  const [multiMonthCount, setMultiMonthCount] = useState(3);
  const [customRange, setCustomRange] = useState([dayjs().format('YYYY-MM-DD'), dayjs().add(2, 'month').endOf('month').format('YYYY-MM-DD')]);
  const [rangeModalVisible, setRangeModalVisible] = useState(false);
  const [showCustomStartPicker, setShowCustomStartPicker] = useState(false);
  const [showCustomEndPicker, setShowCustomEndPicker] = useState(false);
  const [selectedDate, setSelectedDate] = useState(dayjs());
  const [showDatePickerModal, setShowDatePickerModal] = useState(false);

  // Custom Picker States
  const [selHour, setSelHour] = useState('12');
  const [selMin, setSelMin] = useState('00');
  const [selPeriod, setSelPeriod] = useState('PM');
  const [errors, setErrors] = useState({});

  const [submitting, setSubmitting] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  
  // Status Modal State
  const [statusModalVisible, setStatusModalVisible] = useState(false);
  const [selectedActivity, setSelectedActivity] = useState(null);
  const [remarks, setRemarks] = useState('');
  const [nextStatus, setNextStatus] = useState('');
  const [isEditMode, setIsEditMode] = useState(false);
  const [editingActivityId, setEditingActivityId] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [detailModalVisible, setDetailModalVisible] = useState(false);
  const [masterTitles, setMasterTitles] = useState([]);
  const [showTitleDropdown, setShowTitleDropdown] = useState(false);
  const [showTitlePickerModal, setShowTitlePickerModal] = useState(false);
  const [creationTab, setCreationTab] = useState('SINGLE'); // 'SINGLE' | 'MULTIPLE'
  const [singleStaffId, setSingleStaffId] = useState(null);
  const [multiStaffId, setMultiStaffId] = useState(null);
  const [multiMonths, setMultiMonths] = useState([dayjs().format('YYYY-MM')]);
  const [multiExcludeSundays, setMultiExcludeSundays] = useState(true);
  const [multiJobs, setMultiJobs] = useState([
    { id: 1, title: '', description: '', dayRule: 'ALL_DAYS', turnAroundTime: '' }
  ]);
  const [showMultiMonthModal, setShowMultiMonthModal] = useState(false);
  const [showMultiDayRuleModal, setShowMultiDayRuleModal] = useState(false);
  const [showDomPickerModal, setShowDomPickerModal] = useState(false);
  const [showStaffPickerModal, setShowStaffPickerModal] = useState(false);
  const [staffPickerMode, setStaffPickerMode] = useState('SINGLE'); // 'SINGLE' | 'MULTIPLE'
  const [activeJobIdForDayRule, setActiveJobIdForDayRule] = useState(null);
  const [activeJobIdForTAT, setActiveJobIdForTAT] = useState(null);
  const [activeJobIdForTitle, setActiveJobIdForTitle] = useState(null);
  const [showManageTitlesModal, setShowManageTitlesModal] = useState(false);
  const [newMasterTitleInput, setNewMasterTitleInput] = useState('');

  const [selectedDetailItem, setSelectedDetailItem] = useState(null);
  const itemsPerPage = 12;

  // Transfer Modal State
  const [transferModalVisible, setTransferModalVisible] = useState(false);
  const [staff, setStaff] = useState([]);

  
  const fetchTitles = async () => {
    try {
      const res = await listActivityTitles();
      if (res && res.success) {
        setMasterTitles(res.titles || []);
      }
    } catch (e) {
      console.log('Error fetching titles', e);
    }
  };

  const fetchActivities = async () => {
    try {
      // only show loading if not refreshing
      if (!refreshing) setLoading(true);
      const userStr = await AsyncStorage.getItem('user');
      if (userStr) setCurrentUser(JSON.parse(userStr));

      const [actRes, staffRes] = await Promise.all([
        listMyActivities(),
        listAllStaff()
      ]);

      if (actRes.success) {
        setActivities(actRes.activities);
        setCurrentPage(1);
      }
      if (staffRes.success) setStaff(staffRes.staff);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    fetchActivities();
    fetchTitles();
  };

  useEffect(() => {
    fetchActivities();
    fetchTitles();

    // Check if navigated from Dashboard with a specific status
    if (navigation.getState().routes.find(r => r.name === 'Activity')?.params?.initialStatus) {
      setFilterTab(navigation.getState().routes.find(r => r.name === 'Activity')?.params?.initialStatus);
    }
  }, []);

  const getDayRuleLabel = (rule) => {
    if (!rule || rule === 'ALL_DAYS') return null;
    if (rule === 'MON_TO_FRI') return 'Mon - Fri';
    if (rule === 'MON_ONLY') return 'Every Mon';
    if (rule === 'TUE_ONLY') return 'Every Tue';
    if (rule === 'WED_ONLY') return 'Every Wed';
    if (rule === 'THU_ONLY') return 'Every Thu';
    if (rule === 'FRI_ONLY') return 'Every Fri';
    if (rule === 'SAT_ONLY') return 'Every Sat';
    if (String(rule).startsWith('DATE_')) {
      const d = rule.replace('DATE_', '');
      return `${d}${d === '1' ? 'st' : d === '2' ? 'nd' : d === '3' ? 'rd' : 'th'} of month`;
    }
    return null;
  };

  const getDayRuleFullLabel = (rule) => {
    if (!rule || rule === 'ALL_DAYS') return 'All Working Days (Mon - Sat)';
    if (rule === 'MON_TO_FRI') return 'Weekdays Only (Mon - Fri)';
    if (rule === 'MON_ONLY') return 'Every Monday';
    if (rule === 'TUE_ONLY') return 'Every Tuesday';
    if (rule === 'WED_ONLY') return 'Every Wednesday';
    if (rule === 'THU_ONLY') return 'Every Thursday';
    if (rule === 'FRI_ONLY') return 'Every Friday';
    if (rule === 'SAT_ONLY') return 'Every Saturday';
    if (String(rule).startsWith('DATE_')) {
      const d = parseInt(String(rule).replace('DATE_', ''), 10) || 1;
      const suffix = d === 1 || d === 21 || d === 31 ? 'st' : d === 2 || d === 22 ? 'nd' : d === 3 || d === 23 ? 'rd' : 'th';
      return `Specific Date (${d}${suffix})`;
    }
    return rule;
  };

    const getRangeBounds = () => {
    if (scopeFilter === 'DATE') {
      return { start: selectedDate, end: selectedDate, label: selectedDate.format('DD MMM YYYY') };
    }
    if (rangeMode === 'WEEK') {
      const s = rangeAnchorDate.startOf('week');
      const e = s.add(6, 'day');
      return { start: s, end: e, label: `${s.format('DD MMM')} - ${e.format('DD MMM YYYY')}` };
    }
    if (rangeMode === 'MONTH') {
      const s = rangeAnchorDate.startOf('month');
      const e = rangeAnchorDate.endOf('month');
      return { start: s, end: e, label: rangeAnchorDate.format('MMMM YYYY') };
    }
    if (rangeMode === 'MULTI_MONTH') {
      const s = rangeAnchorDate.startOf('month');
      const e = rangeAnchorDate.add(multiMonthCount - 1, 'month').endOf('month');
      return { start: s, end: e, label: `${s.format('MMM YYYY')} - ${e.format('MMM YYYY')} (${multiMonthCount}M)` };
    }
    if (rangeMode === 'CUSTOM') {
      const s = dayjs(customRange[0]);
      const e = dayjs(customRange[1]);
      return { start: s, end: e, label: `${s.format('DD MMM')} - ${e.format('DD MMM YYYY')}` };
    }
    const s = rangeAnchorDate.startOf('month');
    const e = rangeAnchorDate.endOf('month');
    return { start: s, end: e, label: rangeAnchorDate.format('MMMM YYYY') };
  };

  const handlePrintActivitiesPdf = async () => {
    try {
      const token = await AsyncStorage.getItem('auth_token');
      const baseURL = API_BASE_URL || 'http://localhost:4000';
      const params = [];
      if (token) params.push(`token=${encodeURIComponent(token)}`);

      if (scopeFilter === 'TODAY') {
        const todayStr = dayjs().format('YYYY-MM-DD');
        params.push(`startDate=${todayStr}`);
        params.push(`endDate=${todayStr}`);
      } else if (scopeFilter === 'DATE') {
        const dateStr = selectedDate.format('YYYY-MM-DD');
        params.push(`startDate=${dateStr}`);
        params.push(`endDate=${dateStr}`);
      } else if (scopeFilter === 'RANGE') {
        const bounds = getRangeBounds();
        params.push(`startDate=${bounds.start.format('YYYY-MM-DD')}`);
        params.push(`endDate=${bounds.end.format('YYYY-MM-DD')}`);
      }

      if (filterTab && filterTab !== 'ALL') {
        params.push(`status=${encodeURIComponent(filterTab)}`);
      }

      const queryString = params.length > 0 ? `?${params.join('&')}` : '';
      const url = `${baseURL}/activities/report/pdf${queryString}`;

      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.open(url, '_blank');
      } else {
        await Linking.openURL(url);
      }
    } catch (e) {
      console.error('Error opening activity PDF:', e);
      notifyError('Failed to open activity PDF');
    }
  };

  const handleNavigatePeriod = (direction) => {
    setCurrentPage(1);
    if (scopeFilter === 'DATE') {
      setSelectedDate(prev => direction === 'prev' ? prev.subtract(1, 'day') : prev.add(1, 'day'));
      return;
    }
    setScopeFilter('RANGE');
    if (rangeMode === 'WEEK') {
      setRangeAnchorDate(prev => direction === 'prev' ? prev.subtract(7, 'day') : prev.add(7, 'day'));
    } else if (rangeMode === 'MONTH') {
      setRangeAnchorDate(prev => direction === 'prev' ? prev.subtract(1, 'month') : prev.add(1, 'month'));
    } else if (rangeMode === 'MULTI_MONTH') {
      setRangeAnchorDate(prev => direction === 'prev' ? prev.subtract(multiMonthCount, 'month') : prev.add(multiMonthCount, 'month'));
    } else if (rangeMode === 'CUSTOM') {
      const diffDays = dayjs(customRange[1]).diff(dayjs(customRange[0]), 'day') + 1;
      if (direction === 'prev') {
        setCustomRange([
          dayjs(customRange[0]).subtract(diffDays, 'day').format('YYYY-MM-DD'),
          dayjs(customRange[1]).subtract(diffDays, 'day').format('YYYY-MM-DD')
        ]);
      } else {
        setCustomRange([
          dayjs(customRange[0]).add(diffDays, 'day').format('YYYY-MM-DD'),
          dayjs(customRange[1]).add(diffDays, 'day').format('YYYY-MM-DD')
        ]);
      }
    }
  };

  const todayStr = dayjs().format('YYYY-MM-DD');
  const currentBounds = getRangeBounds();
  const rangeStartStr = currentBounds.start.format('YYYY-MM-DD');
  const rangeEndStr = currentBounds.end.format('YYYY-MM-DD');

  const filtered = activities.filter(a => {
    if (filterTab === 'DUE') {
      if (!getOverdueStatus(a)) return false;
    } else if (filterTab !== 'ALL' && a.status !== filterTab) {
      return false;
    }
    const itemDate = a.date || a.turnAroundDate || (a.createdAt ? dayjs(a.createdAt).format('YYYY-MM-DD') : '');
    if (scopeFilter === 'TODAY') {
      return itemDate === todayStr;
    }
    if (scopeFilter === 'DATE') {
      return itemDate === selectedDate.format('YYYY-MM-DD');
    }
    if (scopeFilter === 'RANGE') {
      return itemDate >= rangeStartStr && itemDate <= rangeEndStr;
    }
    return true;
  });
  const totalPages = Math.ceil(filtered.length / itemsPerPage);
  const paginated = filtered.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  
  const addMultiJob = () => {
    setMultiJobs(prev => [
      ...prev,
      { id: Date.now(), title: '', description: '', dayRule: 'ALL_DAYS', turnAroundTime: '' }
    ]);
  };

  const removeMultiJob = (jobId) => {
    if (multiJobs.length <= 1) return;
    setMultiJobs(prev => prev.filter(j => j.id !== jobId));
  };

  const updateMultiJob = (jobId, field, val) => {
    setMultiJobs(prev => prev.map(j => j.id === jobId ? { ...j, [field]: val } : j));
  };

  const handleCreateNewMasterTitle = async () => {
    if (!newMasterTitleInput.trim()) return;
    try {
      const res = await createActivityTitle(newMasterTitleInput.trim());
      if (res && res.success) {
        notifySuccess('Master title created');
        setNewMasterTitleInput('');
        fetchTitles();
      }
    } catch (e) {
      notifyError('Failed to create title');
    }
  };

  const handleCreateBulk = async () => {
    const emptyJob = multiJobs.find(j => !j.title.trim());
    if (emptyJob) {
      notifyError('Please enter a title for all activities');
      return;
    }
    setSubmitting(true);
    try {
      // Auto-save new titles to master list
      multiJobs.forEach(j => {
        const titleStr = j.title.trim();
        if (titleStr && !masterTitles.some(t => t.title.toLowerCase() === titleStr.toLowerCase())) {
          createActivityTitle(titleStr).catch(() => {});
        }
      });

      const targetUserId = multiStaffId || currentUser?.id;
      const payload = {
        userId: targetUserId,
        months: multiMonths,
        excludeSundays: multiExcludeSundays,
        activities: multiJobs.map(j => ({
          title: j.title.trim(),
          description: (j.description || '').trim(),
          dayRule: j.dayRule,
          turnAroundTime: j.turnAroundTime || null
        }))
      };
      const res = await createBulkActivities(payload);
      if (res && res.success) {
        notifySuccess(res.message || 'Jobs scheduled successfully');
        setModalVisible(false);
        resetForm();
        setMultiJobs([{ id: 1, title: '', description: '', dayRule: 'ALL_DAYS', turnAroundTime: '' }]);
        fetchActivities();
        fetchTitles();
      }
    } catch (e) {
      notifyError(e?.response?.data?.message || 'Failed to schedule jobs');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreate = async () => {
    const newErrors = {};
    if (!newTitle.trim()) newErrors.title = 'Title is required';
    if (!newDesc.trim()) newErrors.description = 'Description is required';

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const targetUserId = singleStaffId || currentUser?.id;
      const targetDate = newTAD ? dayjs(newTAD).format('YYYY-MM-DD') : dayjs().format('YYYY-MM-DD');
      const payload = {
        userId: targetUserId,
        title: newTitle.trim(),
        description: newDesc.trim(),
        remarks: newRemarks.trim(),
        turnAroundTime: newTAT,
        turnAroundDate: newTAD ? dayjs(newTAD).format('YYYY-MM-DD') : null,
        status: isEditMode ? undefined : 'SCHEDULE',
        date: targetDate
      };

      if (!isEditMode && newTitle.trim()) {
        const exists = masterTitles.some(t => t.title.toLowerCase() === newTitle.trim().toLowerCase());
        if (!exists) {
          createActivityTitle(newTitle.trim()).catch(() => {});
        }
      }
      const res = isEditMode
        ? await updateActivity(editingActivityId, payload)
        : await createActivity(payload);

      if (res.success) {
        notifySuccess(isEditMode ? 'Activity updated' : 'Activity created');
        setModalVisible(false);
        resetForm();
        fetchActivities();
        fetchTitles();
      }
    } catch (e) {
      const errMsg = e?.response?.data?.message || `Failed to ${isEditMode ? 'update' : 'create'} activity`;
      notifyError(errMsg);
    } finally {
      setSubmitting(false);
    }
  };

  const resetForm = () => {
    setNewTitle('');
    setNewDesc('');
    setNewRemarks('');
    setNewTAT('');
    setNewTAD(null);
    setErrors({});
    setIsEditMode(false);
    setEditingActivityId(null);
    setSingleStaffId(null);
    setMultiStaffId(null);
    setCreationTab('SINGLE');
    setMultiJobs([{ id: 1, title: '', description: '', dayRule: 'ALL_DAYS', turnAroundTime: '' }]);
  };

  const openEditModal = (activity) => {
    setIsEditMode(true);
    setEditingActivityId(activity.id);
    setNewTitle(activity.title || '');
    setNewDesc(activity.description || '');
    setNewRemarks(activity.remarks || '');
    setNewTAT(activity.turnAroundTime || '');
    setNewTAD(activity.turnAroundDate ? new Date(activity.turnAroundDate) : null);
    setErrors({});
    setModalVisible(true);
  };

  const handleConfirmTime = () => {
    const timeStr = `${selHour}:${selMin} ${selPeriod}`;
    if (activeJobIdForTAT) {
      updateMultiJob(activeJobIdForTAT, 'turnAroundTime', timeStr);
      setActiveJobIdForTAT(null);
    } else {
      setNewTAT(timeStr);
    }
    setShowTATPicker(false);
  };

  const handleUpdateStatus = async () => {
    if (!selectedActivity || !nextStatus) return;
    setSubmitting(true);
    try {
      const res = await updateActivityStatus(selectedActivity.id, nextStatus, remarks);
      if (res.success) {
        notifySuccess(`Status updated to ${nextStatus}`);
        setStatusModalVisible(false);
        setRemarks('');
        fetchActivities();
        setSelectedDetailItem(prev => (prev ? { ...prev, status: nextStatus, remarks } : null));
      }
    } catch (e) {
      const errMsg = e?.response?.data?.message || 'Update failed';
      notifyError(errMsg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleTransfer = async (targetUserId) => {
    if (!selectedActivity) return;
    setSubmitting(true);
    try {
      const res = await transferActivity(selectedActivity.id, targetUserId);
      if (res.success) {
        notifySuccess('Activity shared successfully');
        setTransferModalVisible(false);
        fetchActivities();
        const staffObj = staff.find(s => s.userId === targetUserId);
        setSelectedDetailItem(prev => (prev ? { ...prev, transferredToId: targetUserId, transferredTo: { profile: { name: staffObj?.name || 'Staff' } } } : null));
      }
    } catch (e) {
      notifyError('Failed to share activity');
    } finally {
      setSubmitting(false);
    }
  };

  const hours = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));
  const minutes = ['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'];



  const renderItem = ({ item }) => {
    const currentStatus = STATUS_OPTIONS.find(s => s.value === item.status) || STATUS_OPTIONS.find(s => s.value === 'SCHEDULE');
    const overdueStatus = getOverdueStatus(item);

    const isToday = item.date === todayStr;
    const itemDateFormatted = item.date ? dayjs(item.date).format('DD MMM') : '';

    return (
      <TouchableOpacity
        style={styles.activityListItem}
        activeOpacity={0.7}
        onPress={() => {
          setSelectedDetailItem(item);
          setDetailModalVisible(true);
        }}
      >
        {/* Left Status Indicator Bar */}
        <View style={[styles.listItemStatusIndicator, { backgroundColor: currentStatus.color }]} />

        {/* Main Body */}
        <View style={styles.listItemMain}>
          {/* Row 1: Title and Lock */}
          <View style={styles.listItemHeaderRow}>
            <Text style={styles.listItemTitle} numberOfLines={1}>
              {item.title}
            </Text>
            {item.isClosed && (
              <Text style={{ fontSize: 12, marginLeft: 4 }}>🔒</Text>
            )}
          </View>

          {/* Row 2: Badges + Date / TAT */}
          <View style={styles.listItemSubRow}>
            {item.batchId ? (
              <View style={[styles.microBadge, { backgroundColor: '#F3E8FF' }]}>
                <Text style={[styles.microBadgeText, { color: '#7E22CE' }]}>ROUTINE</Text>
              </View>
            ) : (
              <View style={[styles.microBadge, { backgroundColor: '#E0F2FE' }]}>
                <Text style={[styles.microBadgeText, { color: '#0369A1' }]}>SINGLE</Text>
              </View>
            )}

            {getDayRuleLabel(item.dayRule) ? (
              <View style={[styles.microBadge, { backgroundColor: '#F1F5F9' }]}>
                <Text style={[styles.microBadgeText, { color: '#475467' }]}>{getDayRuleLabel(item.dayRule)}</Text>
              </View>
            ) : null}

            <Text style={styles.listItemDateText}>
              {isToday ? 'Today' : itemDateFormatted}
              {item.turnAroundTime ? ' • ' + item.turnAroundTime : ''}
            </Text>
          </View>
        </View>

        {/* Right Info: Status Pill + Chevron */}
        <View style={styles.listItemRightCol}>
          <View style={[styles.microStatusPill, { backgroundColor: currentStatus.bg }]}>
            <Text style={[styles.microStatusPillText, { color: currentStatus.color }]}>
              {currentStatus.label}
            </Text>
          </View>
          {overdueStatus ? (
            <View style={[styles.microStatusPill, { backgroundColor: '#FEE2E2', marginTop: 3 }]}>
              <Text style={[styles.microStatusPillText, { color: '#DC2626' }]}>DUE</Text>
            </View>
          ) : null}
          <Text style={styles.chevronIcon}>›</Text>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Image source={require('../assets/arrow.png')} style={styles.backIcon} />
          <Text style={styles.headerTitle}>Activity</Text>
        </TouchableOpacity>
      </View>

      {/* Date Range Filter Bar like SS2 with Period Selector */}
      <View style={styles.dateFilterContainer}>
        {/* Today Pill */}
        <TouchableOpacity
          onPress={() => {
            setScopeFilter('TODAY');
            setCurrentPage(1);
          }}
          style={[
            styles.todayBtn,
            scopeFilter === 'TODAY' && styles.todayBtnActive
          ]}
        >
          <Text style={[styles.todayBtnText, scopeFilter === 'TODAY' && styles.todayBtnTextActive]}>
            Today
          </Text>
        </TouchableOpacity>

        {/* Date Range Capsule: < Period ▾ > */}
        <View style={[
          styles.dateRangeCapsule,
          (scopeFilter === 'RANGE' || scopeFilter === 'DATE') && styles.dateRangeCapsuleActive
        ]}>
          <TouchableOpacity
            onPress={() => handleNavigatePeriod('prev')}
            style={styles.dateNavArrowBtn}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Text style={styles.dateNavArrowText}>‹</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setRangeModalVisible(true)}
            style={styles.dateNavCenterBtn}
          >
            <Text style={[styles.dateNavText, (scopeFilter === 'RANGE' || scopeFilter === 'DATE') && styles.dateNavTextActive]} numberOfLines={1}>
              {currentBounds.label} ▾
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => handleNavigatePeriod('next')}
            style={styles.dateNavArrowBtn}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Text style={styles.dateNavArrowText}>›</Text>
          </TouchableOpacity>
        </View>

        {/* Calendar Picker Button */}
        <TouchableOpacity
          onPress={() => setShowDatePickerModal(true)}
          style={[
            styles.calendarBtn,
            scopeFilter === 'DATE' && styles.calendarBtnActive
          ]}
        >
          <Text style={{ fontSize: 16 }}>📅</Text>
        </TouchableOpacity>

        {/* Print / Export PDF Button */}
        <TouchableOpacity
          onPress={handlePrintActivitiesPdf}
          style={styles.pdfDownloadBtn}
        >
          <Text style={{ fontSize: 13, marginRight: 4 }}>📄</Text>
          <Text style={styles.pdfDownloadBtnText}>PDF</Text>
        </TouchableOpacity>
      </View>

      {/* Range Selection Modal */}
      <Modal
        visible={rangeModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setRangeModalVisible(false)}
      >
        <Pressable 
          style={styles.modalOverlay}
          onPress={() => setRangeModalVisible(false)}
        >
          <Pressable style={styles.rangeModalCard} onPress={e => e.stopPropagation()}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <Text style={{ fontSize: 16, fontWeight: '700', color: '#0F172A' }}>
                Select View Scope & Period
              </Text>
              <TouchableOpacity onPress={() => setRangeModalVisible(false)}>
                <Text style={{ fontSize: 20, color: '#64748B', fontWeight: '700' }}>✕</Text>
              </TouchableOpacity>
            </View>

            <View style={{ gap: 8 }}>
              {/* Option: Pick Particular Date */}
              <TouchableOpacity
                style={[styles.rangeOptionItem, scopeFilter === 'DATE' && styles.rangeOptionItemActive]}
                onPress={() => {
                  setRangeModalVisible(false);
                  setTimeout(() => setShowDatePickerModal(true), 250);
                }}
              >
                <Text style={{ fontSize: 18 }}>📅</Text>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rangeOptionTitle, scopeFilter === 'DATE' && styles.rangeOptionTitleActive]}>
                    Particular Date (Calendar Picker)
                  </Text>
                  <Text style={styles.rangeOptionSub}>
                    {scopeFilter === 'DATE' ? `Selected: ${selectedDate.format('DD MMMM YYYY')}` : 'Pick any specific day from calendar'}
                  </Text>
                </View>
                {scopeFilter === 'DATE' ? (
                  <Text style={{ color: '#125EC9', fontWeight: '700' }}>✓</Text>
                ) : (
                  <Text style={{ color: '#125EC9', fontSize: 12, fontWeight: '600' }}>Pick 📅</Text>
                )}
              </TouchableOpacity>

              {/* Option: This Month */}
              <TouchableOpacity
                style={[styles.rangeOptionItem, rangeMode === 'MONTH' && styles.rangeOptionItemActive]}
                onPress={() => {
                  setRangeMode('MONTH');
                  setRangeAnchorDate(dayjs());
                  setScopeFilter('RANGE');
                  setCurrentPage(1);
                  setRangeModalVisible(false);
                }}
              >
                <Text style={{ fontSize: 18 }}>🗓️</Text>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rangeOptionTitle, rangeMode === 'MONTH' && styles.rangeOptionTitleActive]}>
                    Entire Month ({dayjs().format('MMMM YYYY')})
                  </Text>
                  <Text style={styles.rangeOptionSub}>View all tasks scheduled in the full month</Text>
                </View>
                {rangeMode === 'MONTH' && <Text style={{ color: '#125EC9', fontWeight: '700' }}>✓</Text>}
              </TouchableOpacity>

              {/* Option: 2 Months */}
              <TouchableOpacity
                style={[styles.rangeOptionItem, rangeMode === 'MULTI_MONTH' && multiMonthCount === 2 && styles.rangeOptionItemActive]}
                onPress={() => {
                  setRangeMode('MULTI_MONTH');
                  setMultiMonthCount(2);
                  setRangeAnchorDate(dayjs());
                  setScopeFilter('RANGE');
                  setCurrentPage(1);
                  setRangeModalVisible(false);
                }}
              >
                <Text style={{ fontSize: 18 }}>🗓️</Text>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rangeOptionTitle, rangeMode === 'MULTI_MONTH' && multiMonthCount === 2 && styles.rangeOptionTitleActive]}>
                    Next 2 Months ({dayjs().format('MMM')} - {dayjs().add(1, 'month').format('MMM YYYY')})
                  </Text>
                  <Text style={styles.rangeOptionSub}>View 2 months of schedules together</Text>
                </View>
                {rangeMode === 'MULTI_MONTH' && multiMonthCount === 2 && <Text style={{ color: '#125EC9', fontWeight: '700' }}>✓</Text>}
              </TouchableOpacity>

              {/* Option: 3 Months */}
              <TouchableOpacity
                style={[styles.rangeOptionItem, rangeMode === 'MULTI_MONTH' && multiMonthCount === 3 && styles.rangeOptionItemActive]}
                onPress={() => {
                  setRangeMode('MULTI_MONTH');
                  setMultiMonthCount(3);
                  setRangeAnchorDate(dayjs());
                  setScopeFilter('RANGE');
                  setCurrentPage(1);
                  setRangeModalVisible(false);
                }}
              >
                <Text style={{ fontSize: 18 }}>🗓️</Text>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rangeOptionTitle, rangeMode === 'MULTI_MONTH' && multiMonthCount === 3 && styles.rangeOptionTitleActive]}>
                    Next 3 Months (Quarter View)
                  </Text>
                  <Text style={styles.rangeOptionSub}>View 3 months of recurring routines</Text>
                </View>
                {rangeMode === 'MULTI_MONTH' && multiMonthCount === 3 && <Text style={{ color: '#125EC9', fontWeight: '700' }}>✓</Text>}
              </TouchableOpacity>

              {/* Option: 4 Months */}
              <TouchableOpacity
                style={[styles.rangeOptionItem, rangeMode === 'MULTI_MONTH' && multiMonthCount === 4 && styles.rangeOptionItemActive]}
                onPress={() => {
                  setRangeMode('MULTI_MONTH');
                  setMultiMonthCount(4);
                  setRangeAnchorDate(dayjs());
                  setScopeFilter('RANGE');
                  setCurrentPage(1);
                  setRangeModalVisible(false);
                }}
              >
                <Text style={{ fontSize: 18 }}>🗓️</Text>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rangeOptionTitle, rangeMode === 'MULTI_MONTH' && multiMonthCount === 4 && styles.rangeOptionTitleActive]}>
                    Next 4 Months View
                  </Text>
                  <Text style={styles.rangeOptionSub}>View 4 months of routines together</Text>
                </View>
                {rangeMode === 'MULTI_MONTH' && multiMonthCount === 4 && <Text style={{ color: '#125EC9', fontWeight: '700' }}>✓</Text>}
              </TouchableOpacity>

              {/* Option: This Week */}
              <TouchableOpacity
                style={[styles.rangeOptionItem, rangeMode === 'WEEK' && styles.rangeOptionItemActive]}
                onPress={() => {
                  setRangeMode('WEEK');
                  setRangeAnchorDate(dayjs());
                  setScopeFilter('RANGE');
                  setCurrentPage(1);
                  setRangeModalVisible(false);
                }}
              >
                <Text style={{ fontSize: 18 }}>📅</Text>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rangeOptionTitle, rangeMode === 'WEEK' && styles.rangeOptionTitleActive]}>
                    Weekly View (7 Days)
                  </Text>
                  <Text style={styles.rangeOptionSub}>View week by week schedule</Text>
                </View>
                {rangeMode === 'WEEK' && <Text style={{ color: '#125EC9', fontWeight: '700' }}>✓</Text>}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Particular Date Calendar Picker Modal */}
      <CustomDatePicker
        visible={showDatePickerModal}
        onClose={() => setShowDatePickerModal(false)}
        onSelect={(date) => {
          setSelectedDate(dayjs(date));
          setScopeFilter('DATE');
          setCurrentPage(1);
          setShowDatePickerModal(false);
        }}
        initialDate={selectedDate.toDate()}
      />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabBarWrapper}
        contentContainerStyle={styles.tabBar}
      >
        {STATUS_OPTIONS.map(tab => (
          <TouchableOpacity
            key={tab.value}
            style={[styles.tab, filterTab === tab.value && styles.activeTab]}
            onPress={() => {
              setFilterTab(tab.value);
              setCurrentPage(1);
            }}
          >
            <Text style={[styles.tabText, filterTab === tab.value && styles.activeTabText]} numberOfLines={1}>
              {tab.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {loading ? (
        <ActivityIndicator size="large" color="#125EC9" style={{ marginTop: 50 }} />
      ) : (
        <FlatList
          data={paginated}
          keyExtractor={item => String(item.id)}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          ListEmptyComponent={
            <View style={{ paddingVertical: 40, alignItems: 'center', paddingHorizontal: 20 }}>
              <Text style={{ fontSize: 32, marginBottom: 8 }}>
                {scopeFilter === 'TODAY' ? '📅' : '📋'}
              </Text>
              <Text style={[styles.empty, { marginBottom: 6 }]}>
                {scopeFilter === 'TODAY' 
                  ? 'No tasks scheduled for today.' 
                  : `No tasks found for ${currentBounds.label}.`}
              </Text>
              {scopeFilter === 'TODAY' && (
                <TouchableOpacity 
                  onPress={() => { setScopeFilter('RANGE'); setCurrentPage(1); }}
                  style={{ marginTop: 8, paddingVertical: 6, paddingHorizontal: 14, backgroundColor: '#EFF6FF', borderRadius: 20 }}
                >
                  <Text style={{ color: '#125EC9', fontWeight: '600', fontSize: 13 }}>
                    View Weekly Tasks →
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          }
          ListFooterComponent={totalPages > 1 ? (
            <View style={styles.paginationContainer}>
              <TouchableOpacity 
                style={[styles.pageBtn, currentPage === 1 && styles.pageBtnDisabled]} 
                onPress={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage === 1}
              >
                <Text style={[styles.pageBtnText, currentPage === 1 && styles.pageBtnTextDisabled]}>Prev</Text>
              </TouchableOpacity>
              
              <Text style={styles.pageIndicator}>{currentPage} / {totalPages}</Text>

              <TouchableOpacity 
                style={[styles.pageBtn, currentPage === totalPages && styles.pageBtnDisabled]} 
                onPress={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
              >
                <Text style={[styles.pageBtnText, currentPage === totalPages && styles.pageBtnTextDisabled]}>Next</Text>
              </TouchableOpacity>
            </View>
          ) : <View style={{ height: 100 }} />}
        />
      )}

      <TouchableOpacity
        style={styles.fab}
        onPress={() => setModalVisible(true)}
        activeOpacity={0.8}
      >
        <Text style={styles.fabText}>+</Text>
      </TouchableOpacity>

      <Modal visible={modalVisible} transparent animationType="slide">
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBg}
        >
          <View style={[styles.modalContent, { maxHeight: '92%' }]}>
            {/* Modal Top Header */}
            <View style={styles.modalTop}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>
                  {isEditMode
                    ? 'Edit Activity'
                    : creationTab === 'SINGLE'
                    ? 'Single Day Job'
                    : 'Multiple Day Job Schedule'}
                </Text>
                <Text style={{ fontSize: 11, color: '#64748B', marginTop: 1 }}>
                  {isEditMode
                    ? 'Update activity details'
                    : creationTab === 'SINGLE'
                    ? 'Assign a job for a specific single day'
                    : 'Assign jobs across selected months on applicable days'}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => { setModalVisible(false); resetForm(); }}
                style={{ padding: 6 }}
              >
                <Text style={styles.closeModalText}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* Creation Tab Toggle (Single Day Job vs Multiple Day Job) */}
            {!isEditMode && (
              <View style={styles.creationToggleBar}>
                <TouchableOpacity
                  style={[styles.creationToggleBtn, creationTab === 'SINGLE' && styles.creationToggleBtnActive]}
                  onPress={() => setCreationTab('SINGLE')}
                >
                  <Text style={[styles.creationToggleText, creationTab === 'SINGLE' && styles.creationToggleTextActive]}>
                    📅 Single Day Job
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.creationToggleBtn, creationTab === 'MULTIPLE' && styles.creationToggleBtnActive]}
                  onPress={() => setCreationTab('MULTIPLE')}
                >
                  <Text style={[styles.creationToggleText, creationTab === 'MULTIPLE' && styles.creationToggleTextActive]}>
                    🗓️ Multiple Day Job
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 16 }}>
              {creationTab === 'SINGLE' || isEditMode ? (
                /* ================= SINGLE DAY JOB FORM ================= */
                <View>
                  {/* Assign To Staff */}
                  <View style={{ marginBottom: 12 }}>
                    <Text style={styles.fieldLabel}>Assign To Staff *</Text>
                    <TouchableOpacity
                      style={styles.selectorInputBox}
                      onPress={() => {
                        setStaffPickerMode('SINGLE');
                        setShowStaffPickerModal(true);
                      }}
                    >
                      <Text style={{ fontSize: 15, marginRight: 6 }}>👤</Text>
                      <Text style={styles.selectorInputText}>
                        {staff.find(s => s.userId === singleStaffId)?.name || currentUser?.name || 'Self'}
                      </Text>
                      <Text style={{ color: '#125EC9', fontWeight: '700', fontSize: 13 }}>▾ Change</Text>
                    </TouchableOpacity>
                  </View>

                  {/* Date & Time Row */}
                  <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
                    <TouchableOpacity
                      style={[styles.pickerBtn, { flex: 1, marginBottom: 0 }]}
                      onPress={() => setShowTADPicker(true)}
                    >
                      <Text style={styles.pickerLabel}>Target Date *</Text>
                      <Text style={styles.pickerValue}>
                        {newTAD ? dayjs(newTAD).format('DD MMM YYYY') : dayjs().format('DD MMM YYYY')}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.pickerBtn, { flex: 1, marginBottom: 0 }]}
                      onPress={() => {
                        setActiveJobIdForTAT(null);
                        setShowTATPicker(true);
                      }}
                    >
                      <Text style={styles.pickerLabel}>Target Time</Text>
                      <Text style={styles.pickerValue}>{newTAT || 'Select Time'}</Text>
                    </TouchableOpacity>
                  </View>

                  {/* Task Title Row: Typable Input + Dropdown Button */}
                  <View style={{ marginBottom: 12 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <Text style={styles.fieldLabel}>Task Title *</Text>
                      <TouchableOpacity
                        onPress={() => {
                          setActiveJobIdForTitle(null);
                          setShowTitlePickerModal(true);
                        }}
                        style={{ flexDirection: 'row', alignItems: 'center' }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '700', color: '#125EC9' }}>
                          Select from Dropdown ▾
                        </Text>
                      </TouchableOpacity>
                    </View>

                    <View style={[styles.inputRowContainer, errors.title && styles.inputError]}>
                      <TextInput
                        style={[styles.inputInner, { flex: 1 }]}
                        placeholder="Type or select task title *"
                        placeholderTextColor="#9CA3AF"
                        value={newTitle}
                        onChangeText={(val) => {
                          setNewTitle(val);
                          if (errors.title) setErrors({ ...errors, title: null });
                        }}
                      />
                      <TouchableOpacity
                        onPress={() => {
                          setActiveJobIdForTitle(null);
                          setShowTitlePickerModal(true);
                        }}
                        style={styles.inputDropdownIconBtn}
                      >
                        <Text style={{ color: '#125EC9', fontSize: 14, fontWeight: '700' }}>▼</Text>
                      </TouchableOpacity>
                    </View>
                    {errors.title && <Text style={styles.errorText}>{errors.title}</Text>}

                    {/* Quick Preset Chips Row */}
                    {masterTitles.length > 0 && (
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        style={{ marginTop: 6 }}
                        contentContainerStyle={{ gap: 6 }}
                      >
                        {masterTitles.map(t => {
                          const isSelected = newTitle === t.title;
                          return (
                            <TouchableOpacity
                              key={t.id}
                              style={[
                                styles.titleChip,
                                isSelected && styles.titleChipActive
                              ]}
                              onPress={() => {
                                setNewTitle(t.title);
                                if (t.description && !newDesc) setNewDesc(t.description);
                                if (errors.title) setErrors({ ...errors, title: null });
                              }}
                            >
                              <Text style={[styles.titleChipText, isSelected && styles.titleChipTextActive]}>
                                {t.title}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                    )}
                  </View>

                  <View style={{ marginBottom: 12 }}>
                    <Text style={styles.fieldLabel}>Description *</Text>
                    <TextInput
                      style={[styles.input, { height: 75, textAlignVertical: 'top' }, errors.description && styles.inputError]}
                      placeholder="Description *"
                      placeholderTextColor="#9CA3AF"
                      multiline
                      value={newDesc}
                      onChangeText={(val) => {
                        setNewDesc(val);
                        if (errors.description) setErrors({ ...errors, description: null });
                      }}
                    />
                    {errors.description && <Text style={styles.errorText}>{errors.description}</Text>}
                  </View>

                  <View style={{ marginBottom: 16 }}>
                    <Text style={styles.fieldLabel}>Remarks (Optional)</Text>
                    <TextInput
                      style={[styles.input, { height: 50, textAlignVertical: 'top' }]}
                      placeholder="Remarks (Optional)"
                      placeholderTextColor="#9CA3AF"
                      multiline
                      value={newRemarks}
                      onChangeText={setNewRemarks}
                    />
                  </View>

                  <TouchableOpacity style={styles.saveBtn} onPress={handleCreate} disabled={submitting}>
                    {submitting ? (
                      <ActivityIndicator color="#fff" />
                    ) : (
                      <Text style={styles.saveBtnText}>{isEditMode ? 'Update Activity' : 'Save Activity'}</Text>
                    )}
                  </TouchableOpacity>
                </View>
              ) : (
                /* ================= MULTIPLE DAY JOB FORM (EXACT MATCH WITH WEB) ================= */
                <View>
                  {/* Top Configuration Box (Gray Card) */}
                  <View style={styles.multiMonthCard}>
                    {/* Assign To Staff */}
                    <View style={{ marginBottom: 10 }}>
                      <Text style={styles.fieldLabel}>Assign To Staff *</Text>
                      <TouchableOpacity
                        style={styles.selectorInputBox}
                        onPress={() => {
                          setStaffPickerMode('MULTIPLE');
                          setShowStaffPickerModal(true);
                        }}
                      >
                        <Text style={{ fontSize: 15, marginRight: 6 }}>👤</Text>
                        <Text style={styles.selectorInputText}>
                          {staff.find(s => s.userId === multiStaffId)?.name || currentUser?.name || 'Select staff member'}
                        </Text>
                        <Text style={{ color: '#125EC9', fontWeight: '700', fontSize: 13 }}>▾ Change</Text>
                      </TouchableOpacity>
                    </View>

                    {/* Select Applicable Months */}
                    <View style={{ marginBottom: 10 }}>
                      <Text style={styles.fieldLabel}>Select Applicable Months *</Text>
                      <TouchableOpacity
                        style={styles.selectorInputBox}
                        onPress={() => setShowMultiMonthModal(true)}
                      >
                        <Text style={{ fontSize: 15, marginRight: 6 }}>📅</Text>
                        <Text style={styles.selectorInputText}>
                          {multiMonths.length === 1
                            ? dayjs(multiMonths[0]).format('MMMM YYYY')
                            : `${dayjs(multiMonths[0]).format('MMM YYYY')} - ${dayjs(multiMonths[multiMonths.length - 1]).format('MMM YYYY')} (${multiMonths.length} Months)`}
                        </Text>
                        <Text style={{ color: '#125EC9', fontWeight: '700', fontSize: 13 }}>▾ Select</Text>
                      </TouchableOpacity>
                    </View>

                    {/* Exclude Sundays & Counter Row */}
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 2 }}>
                      <TouchableOpacity
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
                        onPress={() => setMultiExcludeSundays(!multiExcludeSundays)}
                      >
                        <View style={[styles.checkboxBox, multiExcludeSundays && styles.checkboxBoxActive]}>
                          {multiExcludeSundays && <Text style={{ color: '#fff', fontSize: 12, fontWeight: 'bold' }}>✓</Text>}
                        </View>
                        <Text style={{ fontSize: 12.5, fontWeight: '500', color: '#334155' }}>
                          Exclude Sundays (working days only)
                        </Text>
                      </TouchableOpacity>

                      <Text style={{ fontSize: 12, color: '#64748B', fontWeight: '500' }}>
                        Selected: {multiMonths.length} mo
                      </Text>
                    </View>
                  </View>

                  {/* Activities Section Header */}
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, marginBottom: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Text style={{ fontSize: 15, fontWeight: '800', color: '#0F172A' }}>
                        Activities ({multiJobs.length})
                      </Text>
                      <TouchableOpacity
                        onPress={() => setShowManageTitlesModal(true)}
                        style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 2, paddingHorizontal: 6, backgroundColor: '#EFF6FF', borderRadius: 4 }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '700', color: '#125EC9' }}>📖 Manage Titles</Text>
                      </TouchableOpacity>
                    </View>
                    <Text style={{ fontSize: 11, color: '#64748B' }}>
                      Repeats on rule days
                    </Text>
                  </View>

                  {/* Multi Jobs List */}
                  <View style={{ marginTop: 6, gap: 10 }}>
                    {multiJobs.map((item, idx) => (
                      <View key={item.id} style={styles.multiJobCard}>
                        {/* Card Header: #Index & Remove button */}
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                          <View style={styles.multiJobBadge}>
                            <Text style={styles.multiJobBadgeText}>#{idx + 1}</Text>
                          </View>
                          {multiJobs.length > 1 ? (
                            <TouchableOpacity
                              onPress={() => removeMultiJob(item.id)}
                              style={{ paddingVertical: 2, paddingHorizontal: 6 }}
                            >
                              <Text style={{ fontSize: 12, color: '#EF4444', fontWeight: '700' }}>✕ Remove</Text>
                            </TouchableOpacity>
                          ) : (
                            <Text style={{ fontSize: 11, color: '#94A3B8' }}>Primary Job</Text>
                          )}
                        </View>

                        {/* Job Title Row: Typable Input + Dropdown Button */}
                        <View style={{ marginBottom: 8 }}>
                          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                            <Text style={{ fontSize: 12, fontWeight: '700', color: '#475467' }}>
                              Job Title *
                            </Text>
                            <TouchableOpacity
                              onPress={() => {
                                setActiveJobIdForTitle(item.id);
                                setShowTitlePickerModal(true);
                              }}
                            >
                              <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#125EC9' }}>
                                Select Title ▾
                              </Text>
                            </TouchableOpacity>
                          </View>

                          <View style={styles.inputRowContainer}>
                            <TextInput
                              style={[styles.inputInner, { flex: 1 }]}
                              placeholder="Select from dropdown or type title *"
                              placeholderTextColor="#9CA3AF"
                              value={item.title}
                              onChangeText={(val) => updateMultiJob(item.id, 'title', val)}
                            />
                            <TouchableOpacity
                              onPress={() => {
                                setActiveJobIdForTitle(item.id);
                                setShowTitlePickerModal(true);
                              }}
                              style={styles.inputDropdownIconBtn}
                            >
                              <Text style={{ color: '#125EC9', fontSize: 14, fontWeight: '700' }}>▼</Text>
                            </TouchableOpacity>
                          </View>

                          {/* Quick Preset Chips for Job Title */}
                          {masterTitles.length > 0 && (
                            <ScrollView
                              horizontal
                              showsHorizontalScrollIndicator={false}
                              style={{ marginTop: 4 }}
                              contentContainerStyle={{ gap: 6 }}
                            >
                              {masterTitles.map(t => {
                                const isSelected = item.title === t.title;
                                return (
                                  <TouchableOpacity
                                    key={t.id}
                                    style={[
                                      styles.titleChip,
                                      isSelected && styles.titleChipActive
                                    ]}
                                    onPress={() => {
                                      updateMultiJob(item.id, 'title', t.title);
                                      if (t.description && !item.description) {
                                        updateMultiJob(item.id, 'description', t.description);
                                      }
                                    }}
                                  >
                                    <Text style={[styles.titleChipText, isSelected && styles.titleChipTextActive]}>
                                      {t.title}
                                    </Text>
                                  </TouchableOpacity>
                                );
                              })}
                            </ScrollView>
                          )}
                        </View>

                        {/* Description / Checklist */}
                        <View style={{ marginBottom: 8 }}>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: '#475467', marginBottom: 4 }}>
                            Description / Checklist (optional)
                          </Text>
                          <TextInput
                            style={[styles.input, { height: 44, paddingVertical: 8, marginBottom: 0 }]}
                            placeholder="Description or checklist instructions"
                            placeholderTextColor="#9CA3AF"
                            value={item.description}
                            onChangeText={(val) => updateMultiJob(item.id, 'description', val)}
                          />
                        </View>

                        {/* Days & Rule + Deadline Time Row */}
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          {/* Applicable Days & Rule (Exact Web Match) */}
                          <View style={{ flex: 1.3 }}>
                            <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#475467', marginBottom: 4 }}>
                              Applicable Days & Rule *
                            </Text>
                            <View style={{ flexDirection: 'row', gap: 6 }}>
                              <TouchableOpacity
                                style={[styles.microSelectorBtn, { flex: String(item.dayRule).startsWith('DATE_') ? 1.6 : 1 }]}
                                onPress={() => {
                                  setActiveJobIdForDayRule(item.id);
                                  setShowMultiDayRuleModal(true);
                                }}
                              >
                                <Text style={{ fontSize: 13, marginRight: 4 }}>🗓️</Text>
                                <Text style={styles.microSelectorText} numberOfLines={1}>
                                  {String(item.dayRule).startsWith('DATE_') ? 'Specific Date of Month' : getDayRuleFullLabel(item.dayRule)}
                                </Text>
                                <Text style={{ color: '#125EC9', fontSize: 10, fontWeight: '700' }}>▾</Text>
                              </TouchableOpacity>

                              {String(item.dayRule).startsWith('DATE_') && (
                                <TouchableOpacity
                                  style={[styles.microSelectorBtn, { width: 78, backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}
                                  onPress={() => {
                                    setActiveJobIdForDayRule(item.id);
                                    setShowDomPickerModal(true);
                                  }}
                                >
                                  <Text style={{ fontSize: 12, marginRight: 2 }}>📌</Text>
                                  <Text style={[styles.microSelectorText, { color: '#125EC9', fontWeight: '800' }]} numberOfLines={1}>
                                    {(() => {
                                      const d = parseInt(String(item.dayRule).replace('DATE_', ''), 10) || 1;
                                      const suffix = d === 1 || d === 21 || d === 31 ? 'st' : d === 2 || d === 22 ? 'nd' : d === 3 || d === 23 ? 'rd' : 'th';
                                      return `${d}${suffix}`;
                                    })()}
                                  </Text>
                                  <Text style={{ color: '#125EC9', fontSize: 10, fontWeight: '700' }}>▾</Text>
                                </TouchableOpacity>
                              )}
                            </View>
                          </View>

                          {/* Deadline Time (TAT) */}
                          <View style={{ flex: 0.9 }}>
                            <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#475467', marginBottom: 4 }}>
                              Deadline Time (TAT)
                            </Text>
                            <TouchableOpacity
                              style={styles.microSelectorBtn}
                              onPress={() => {
                                setActiveJobIdForTAT(item.id);
                                setShowTATPicker(true);
                              }}
                            >
                              <Text style={{ fontSize: 13, marginRight: 4 }}>⏰</Text>
                              <Text style={styles.microSelectorText} numberOfLines={1}>
                                {item.turnAroundTime || 'Set Time'}
                              </Text>
                              <Text style={{ color: '#125EC9', fontSize: 10, fontWeight: '700' }}>▾</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      </View>
                    ))}
                  </View>

                  {/* + Add Another Activity Button */}
                  <TouchableOpacity
                    style={styles.addJobDashedBtn}
                    onPress={addMultiJob}
                  >
                    <Text style={styles.addJobDashedText}>+ Add Another Activity</Text>
                  </TouchableOpacity>

                  {/* Multiple Day Footer Buttons */}
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                    <TouchableOpacity
                      style={styles.cancelActionBtn}
                      onPress={() => {
                        setModalVisible(false);
                        resetForm();
                      }}
                    >
                      <Text style={styles.cancelActionBtnText}>Cancel</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.saveBtn, { flex: 2, marginTop: 0 }]}
                      onPress={handleCreateBulk}
                      disabled={submitting}
                    >
                      {submitting ? (
                        <ActivityIndicator color="#fff" />
                      ) : (
                        <Text style={styles.saveBtnText}>
                          Assign {multiJobs.length} Job{multiJobs.length > 1 ? 's' : ''}
                        </Text>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Target Date Picker Web Fallback */}
      {showTADPicker && Platform.OS === 'web' && (
        <Modal visible transparent animationType="fade">
          <View style={styles.customPickerOverlay}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setShowTADPicker(false)} />
            <View style={[styles.customPickerBox, { maxHeight: '80%' }]}>
              <Text style={styles.pickerTitle}>Select Target Date</Text>
              <ScrollView>
                {Array.from({ length: 30 }, (_, i) => {
                  const d = new Date();
                  d.setDate(d.getDate() + i);
                  return (
                    <TouchableOpacity
                      key={i}
                      style={styles.staffItem}
                      onPress={() => {
                        setNewTAD(d);
                        setShowTADPicker(false);
                      }}
                    >
                      <Text style={styles.staffName}>{d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              <TouchableOpacity style={styles.statusCancelBtn} onPress={() => setShowTADPicker(false)}>
                <Text style={styles.statusCancelText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      )}

      {/* Native DateTimePicker */}
      {showTADPicker && Platform.OS !== 'web' && (
        <DateTimePicker
          value={newTAD || new Date()}
          mode="date"
          display="default"
          onChange={(event, selectedDate) => {
            setShowTADPicker(false);
            if (selectedDate) setNewTAD(selectedDate);
          }}
        />
      )}

      {/* Target Time Picker Modal */}
      {showTATPicker && (
        <Modal visible={showTATPicker} transparent animationType="fade">
          <View style={styles.customPickerOverlay}>
            <View style={styles.customPickerBox}>
              <Text style={styles.pickerTitle}>Set Target Time</Text>

              <View style={styles.pickerColumns}>
                {/* Hours */}
                <View style={styles.pickerCol}>
                  <Text style={styles.colLabel}>HOURS</Text>
                  <ScrollView showsVerticalScrollIndicator={false} style={styles.colScroll}>
                    {hours.map(h => (
                      <TouchableOpacity
                        key={h}
                        style={[styles.colItem, selHour === h && styles.colItemSel]}
                        onPress={() => setSelHour(h)}
                      >
                        <Text style={[styles.colItemText, selHour === h && styles.colItemTextSel]}>{h}</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>

                {/* Minutes */}
                <View style={styles.pickerCol}>
                  <Text style={styles.colLabel}>MINS</Text>
                  <ScrollView showsVerticalScrollIndicator={false} style={styles.colScroll}>
                    {minutes.map(m => (
                      <TouchableOpacity
                        key={m}
                        style={[styles.colItem, selMin === m && styles.colItemSel]}
                        onPress={() => setSelMin(m)}
                      >
                        <Text style={[styles.colItemText, selMin === m && styles.colItemTextSel]}>{m}</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>

                {/* AM/PM */}
                <View style={[styles.pickerCol, { flex: 0.7 }]}>
                  <Text style={styles.colLabel}>AM/PM</Text>
                  <View style={styles.periodBox}>
                    {['AM', 'PM'].map(p => (
                      <TouchableOpacity
                        key={p}
                        style={[styles.periodBtn, selPeriod === p && styles.periodBtnSel]}
                        onPress={() => setSelPeriod(p)}
                      >
                        <Text style={[styles.periodBtnText, selPeriod === p && styles.periodBtnTextSel]}>{p}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              </View>

              <View style={styles.pickerFooter}>
                <TouchableOpacity style={styles.cancelBtn} onPress={() => setShowTATPicker(false)}>
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.confirmBtn} onPress={handleConfirmTime}>
                  <Text style={styles.confirmBtnText}>Set Time</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* Status Selection & Remarks Modal */}
      <Modal visible={statusModalVisible} transparent animationType="fade">
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.statusModalOverlay}
        >
          <View style={styles.statusModalContent}>
            <Text style={styles.statusModalTitle}>Update Activity Status</Text>
            <Text style={styles.statusSubTitle}>Status: {nextStatus}</Text>

            <View style={{ marginBottom: 20 }}>
              <Text style={styles.label}>Remarks</Text>
              <TextInput
                style={[styles.input, { height: 80, textAlignVertical: 'top' }]}
                placeholder="Add notes about this status change..."
                placeholderTextColor="#9CA3AF"
                multiline
                value={remarks}
                onChangeText={setRemarks}
              />
            </View>

            <TouchableOpacity
              style={styles.saveBtn}
              onPress={handleUpdateStatus}
              disabled={submitting}
            >
              {submitting ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveBtnText}>Confirm Status</Text>}
            </TouchableOpacity>

            <TouchableOpacity onPress={() => setStatusModalVisible(false)} style={styles.statusCancelBtn}>
              <Text style={styles.statusCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Transfer/Share Modal */}
      <Modal visible={transferModalVisible} transparent animationType="slide">
        <View style={styles.modalBg}>
          <View style={[styles.modalContent, { height: '80%' }]}>
            <View style={styles.modalTop}>
              <Text style={styles.modalTitle}>Share Activity</Text>
              <TouchableOpacity onPress={() => setTransferModalVisible(false)}>
                <Text style={styles.closeModalText}>✕</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.sectionHeading}>Select Staff member to share with:</Text>
            <ScrollView style={{ flex: 1 }}>
              <View style={styles.staffList}>
                {staff.filter(s => s.userId !== currentUser?.id).map(s => (
                  <TouchableOpacity
                    key={s.userId}
                    style={styles.staffItem}
                    onPress={() => handleTransfer(s.userId)}
                  >
                    <View style={styles.staffInfo}>
                       <View style={[styles.avatarMini, { width: 32, height: 32, borderRadius: 16 }]}>
                        <Text style={styles.avatarText}>{s.name[0]}</Text>
                      </View>
                      <View style={{ marginLeft: 12 }}>
                        <Text style={styles.staffName}>{s.name}</Text>
                        <Text style={styles.staffRole}>{s.designation || 'Staff'}</Text>
                      </View>
                    </View>
                    <Text style={{ color: '#125EC9', fontWeight: 'bold' }}>Select</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    
      {/* Activity Detail Modal */}
      <Modal visible={detailModalVisible} transparent animationType="slide" onRequestClose={() => setDetailModalVisible(false)}>
        <View style={styles.detailModalBg}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setDetailModalVisible(false)} />
          <View style={styles.detailModalCard}>
            {/* Modal Header */}
            <View style={styles.detailModalHeader}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.detailModalTitle}>{selectedDetailItem?.title}</Text>
                <View style={styles.detailModalBadges}>
                  {selectedDetailItem?.batchId ? (
                    <View style={[styles.microBadge, { backgroundColor: '#F3E8FF', paddingHorizontal: 6, paddingVertical: 2 }]}>
                      <Text style={[styles.microBadgeText, { color: '#7E22CE', fontWeight: '800' }]}>MONTHLY ROUTINE</Text>
                    </View>
                  ) : (
                    <View style={[styles.microBadge, { backgroundColor: '#E0F2FE', paddingHorizontal: 6, paddingVertical: 2 }]}>
                      <Text style={[styles.microBadgeText, { color: '#0369A1', fontWeight: '800' }]}>SINGLE TASK</Text>
                    </View>
                  )}
                  {getDayRuleLabel(selectedDetailItem?.dayRule) ? (
                    <View style={[styles.microBadge, { backgroundColor: '#F1F5F9', paddingHorizontal: 6, paddingVertical: 2 }]}>
                      <Text style={[styles.microBadgeText, { color: '#475467', fontWeight: '700' }]}>
                        {getDayRuleLabel(selectedDetailItem?.dayRule)}
                      </Text>
                    </View>
                  ) : null}
                  {selectedDetailItem?.isClosed ? (
                    <View style={[styles.microBadge, { backgroundColor: '#FFF1F2', paddingHorizontal: 6, paddingVertical: 2 }]}>
                      <Text style={[styles.microBadgeText, { color: '#E11D48', fontWeight: '800' }]}>🔒 CLOSED</Text>
                    </View>
                  ) : null}
                </View>
              </View>
              <TouchableOpacity onPress={() => setDetailModalVisible(false)} style={styles.detailModalCloseBtn}>
                <Text style={styles.detailModalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 24 }}>
              {/* Meta Info Grid */}
              <View style={styles.detailMetaGrid}>
                <View style={styles.detailMetaBox}>
                  <Text style={styles.detailMetaLabel}>📅 SCHEDULE DATE</Text>
                  <Text style={styles.detailMetaValue}>
                    {selectedDetailItem?.date ? dayjs(selectedDetailItem.date).format('DD MMM YYYY') : 'Today'}
                  </Text>
                </View>
                <View style={styles.detailMetaBox}>
                  <Text style={styles.detailMetaLabel}>⏱ TURN AROUND TIME</Text>
                  <Text style={styles.detailMetaValue}>
                    {selectedDetailItem?.turnAroundTime || 'No TAT'}
                    {selectedDetailItem?.turnAroundDate ? ' (' + dayjs(selectedDetailItem.turnAroundDate).format('DD MMM') + ')' : ''}
                  </Text>
                </View>
                <View style={styles.detailMetaBox}>
                  <Text style={styles.detailMetaLabel}>👤 ASSIGNED BY</Text>
                  <Text style={styles.detailMetaValue}>
                    {selectedDetailItem?.allocatedBy?.profile?.name || 'Admin'}
                  </Text>
                </View>
                {selectedDetailItem?.transferredToId ? (
                  <View style={[styles.detailMetaBox, { backgroundColor: '#F0FDF4', borderColor: '#BBF7D0' }]}>
                    <Text style={[styles.detailMetaLabel, { color: '#16A34A' }]}>👥 SHARED WITH</Text>
                    <Text style={[styles.detailMetaValue, { color: '#16A34A' }]}>
                      {selectedDetailItem?.transferredTo?.profile?.name || 'Staff'}
                    </Text>
                  </View>
                ) : null}
              </View>

              {/* Description */}
              <View style={styles.detailSection}>
                <Text style={styles.detailSectionTitle}>Task Description</Text>
                <Text style={styles.detailSectionBody}>
                  {selectedDetailItem?.description || 'No description provided.'}
                </Text>
              </View>

              {/* Remarks */}
              {selectedDetailItem?.remarks ? (
                <View style={styles.detailSection}>
                  <Text style={styles.detailSectionTitle}>Latest Remarks</Text>
                  <View style={styles.detailRemarksBox}>
                    <Text style={styles.detailRemarksText}>{selectedDetailItem.remarks}</Text>
                  </View>
                </View>
              ) : null}

              {/* Status Update Actions */}
              <View style={styles.detailSection}>
                <Text style={styles.detailSectionTitle}>Update Activity Status</Text>
                <View style={styles.detailStatusGrid}>
                  {STATUS_OPTIONS.filter(opt => opt.value !== 'ALL' && opt.value !== 'DUE').map(opt => {
                    const isActive = selectedDetailItem?.status === opt.value;
                    return (
                      <TouchableOpacity
                        key={opt.value}
                        style={[
                          styles.detailStatusBtn,
                          isActive && { backgroundColor: opt.color, borderColor: opt.color },
                          selectedDetailItem?.isClosed && { opacity: 0.5 }
                        ]}
                        onPress={() => {
                          if (selectedDetailItem?.isClosed) {
                            Alert.alert('Locked', 'This activity is closed and cannot be modified');
                            return;
                          }
                          setSelectedActivity(selectedDetailItem);
                          setNextStatus(opt.value);
                          setRemarks(selectedDetailItem?.remarks || '');
                          setDetailModalVisible(false);
                          setStatusModalVisible(true);
                        }}
                        disabled={selectedDetailItem?.isClosed}
                      >
                        <Text style={[styles.detailStatusBtnText, isActive && { color: '#FFFFFF', fontWeight: '700' }]}>
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* Bottom Action Buttons */}
              <View style={styles.detailActionsRow}>
                {Number(selectedDetailItem?.allocatedById) === Number(currentUser?.id) && !selectedDetailItem?.isClosed && (
                  <TouchableOpacity
                    style={styles.detailActionBtn}
                    onPress={() => {
                      setDetailModalVisible(false);
                      openEditModal(selectedDetailItem);
                    }}
                  >
                    <Text style={styles.detailActionBtnText}>✏️ Edit Activity</Text>
                  </TouchableOpacity>
                )}

                {Number(selectedDetailItem?.allocatedById) === Number(currentUser?.id) && !selectedDetailItem?.transferredToId && !selectedDetailItem?.isClosed && (
                  <TouchableOpacity
                    style={[styles.detailActionBtn, { borderColor: '#125EC9', backgroundColor: '#EFF6FF' }]}
                    onPress={() => {
                      setSelectedActivity(selectedDetailItem);
                      setDetailModalVisible(false);
                      setTransferModalVisible(true);
                    }}
                  >
                    <Text style={[styles.detailActionBtnText, { color: '#125EC9' }]}>👥 Share / Transfer</Text>
                  </TouchableOpacity>
                )}
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

    
      {/* Title Dropdown Picker Modal */}
      <Modal visible={showTitlePickerModal} transparent animationType="slide">
        <View style={styles.modalBg}>
          <View style={[styles.modalContent, { height: '75%', maxHeight: '85%' }]}>
            <View style={styles.modalTop}>
              <View>
                <Text style={styles.modalTitle}>Select Job Title</Text>
                <Text style={{ fontSize: 11, color: '#64748B' }}>Choose existing or type a new title</Text>
              </View>
              <TouchableOpacity onPress={() => setShowTitlePickerModal(false)}>
                <Text style={styles.closeModalText}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* Quick Add New Title Input */}
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 8, marginBottom: 10 }}>
              <TextInput
                style={[styles.input, { flex: 1, marginBottom: 0, height: 42 }]}
                placeholder="+ Create new master title..."
                placeholderTextColor="#9CA3AF"
                value={newMasterTitleInput}
                onChangeText={setNewMasterTitleInput}
              />
              <TouchableOpacity
                style={{ backgroundColor: '#125EC9', paddingHorizontal: 16, justifyContent: 'center', alignItems: 'center', borderRadius: 8 }}
                onPress={handleCreateNewMasterTitle}
              >
                <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>Add</Text>
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1 }}>
              {masterTitles.length === 0 ? (
                <View style={{ padding: 24, alignItems: 'center' }}>
                  <Text style={{ color: '#94A3B8', fontSize: 13 }}>No master titles yet.</Text>
                  <Text style={{ color: '#64748B', fontSize: 12, marginTop: 4 }}>Type above to create one.</Text>
                </View>
              ) : (
                masterTitles.map(t => {
                  const currentVal = activeJobIdForTitle
                    ? multiJobs.find(j => j.id === activeJobIdForTitle)?.title
                    : newTitle;
                  const isSelected = currentVal === t.title;
                  return (
                    <TouchableOpacity
                      key={t.id}
                      style={[styles.staffItem, isSelected && { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}
                      onPress={() => {
                        if (activeJobIdForTitle) {
                          updateMultiJob(activeJobIdForTitle, 'title', t.title);
                          if (t.description) {
                            const curJob = multiJobs.find(j => j.id === activeJobIdForTitle);
                            if (curJob && !curJob.description) {
                              updateMultiJob(activeJobIdForTitle, 'description', t.description);
                            }
                          }
                          setActiveJobIdForTitle(null);
                        } else {
                          setNewTitle(t.title);
                          if (t.description && !newDesc) setNewDesc(t.description);
                          if (errors.title) setErrors({ ...errors, title: null });
                        }
                        setShowTitlePickerModal(false);
                      }}
                    >
                      <Text style={[styles.staffName, isSelected && { color: '#125EC9', fontWeight: 'bold' }]}>
                        {t.title}
                      </Text>
                      {isSelected ? (
                        <Text style={{ color: '#125EC9', fontWeight: 'bold', fontSize: 16 }}>✓</Text>
                      ) : (
                        <Text style={{ color: '#94A3B8', fontSize: 12 }}>Select</Text>
                      )}
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Staff Picker Modal */}
      <Modal visible={showStaffPickerModal} transparent animationType="slide">
        <View style={styles.modalBg}>
          <View style={[styles.modalContent, { height: '75%', maxHeight: '85%' }]}>
            <View style={styles.modalTop}>
              <Text style={styles.modalTitle}>Assign To Staff</Text>
              <TouchableOpacity onPress={() => setShowStaffPickerModal(false)}>
                <Text style={styles.closeModalText}>✕</Text>
              </TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1, marginTop: 10 }}>
              {/* Option to select Self */}
              <TouchableOpacity
                style={[
                  styles.staffItem,
                  (staffPickerMode === 'SINGLE' ? (!singleStaffId || singleStaffId === currentUser?.id) : (!multiStaffId || multiStaffId === currentUser?.id)) && { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }
                ]}
                onPress={() => {
                  if (staffPickerMode === 'SINGLE') {
                    setSingleStaffId(currentUser?.id || null);
                  } else {
                    setMultiStaffId(currentUser?.id || null);
                  }
                  setShowStaffPickerModal(false);
                }}
              >
                <View style={styles.staffInfo}>
                  <Text style={[styles.staffName, { color: '#125EC9' }]}>
                    {currentUser?.name || 'Self'} (Current User)
                  </Text>
                  <Text style={styles.staffRole}>{currentUser?.role || 'Myself'}</Text>
                </View>
                <Text style={{ color: '#125EC9', fontWeight: 'bold' }}>Select</Text>
              </TouchableOpacity>

              {staff.filter(s => s.userId !== currentUser?.id).map(s => {
                const isSelected = staffPickerMode === 'SINGLE' ? singleStaffId === s.userId : multiStaffId === s.userId;
                return (
                  <TouchableOpacity
                    key={s.userId}
                    style={[styles.staffItem, isSelected && { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}
                    onPress={() => {
                      if (staffPickerMode === 'SINGLE') {
                        setSingleStaffId(s.userId);
                      } else {
                        setMultiStaffId(s.userId);
                      }
                      setShowStaffPickerModal(false);
                    }}
                  >
                    <View style={styles.staffInfo}>
                      <Text style={[styles.staffName, isSelected && { color: '#125EC9', fontWeight: 'bold' }]}>
                        {s.name}
                      </Text>
                      <Text style={styles.staffRole}>{s.designation || 'Staff'}</Text>
                    </View>
                    {isSelected ? (
                      <Text style={{ color: '#125EC9', fontWeight: 'bold' }}>✓</Text>
                    ) : (
                      <Text style={{ color: '#94A3B8', fontSize: 12 }}>Select</Text>
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Month Selection Modal for Multiple Day Job */}
      <Modal visible={showMultiMonthModal} transparent animationType="slide">
        <View style={styles.modalBg}>
          <View style={[styles.modalContent, { maxHeight: '65%' }]}>
            <View style={styles.modalTop}>
              <View>
                <Text style={styles.modalTitle}>Select Schedule Months</Text>
                <Text style={{ fontSize: 11, color: '#64748B' }}>Choose duration or individual months</Text>
              </View>
              <TouchableOpacity onPress={() => setShowMultiMonthModal(false)}>
                <Text style={styles.closeModalText}>✕</Text>
              </TouchableOpacity>
            </View>
            <View style={{ gap: 8, marginTop: 10 }}>
              {[1, 2, 3, 4].map(count => {
                const monthsArr = Array.from({ length: count }, (_, i) => dayjs().add(i, 'month').format('YYYY-MM'));
                const isSelected = multiMonths.length === count && multiMonths[0] === monthsArr[0];
                return (
                  <TouchableOpacity
                    key={count}
                    style={[styles.staffItem, isSelected && { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}
                    onPress={() => {
                      setMultiMonths(monthsArr);
                      setShowMultiMonthModal(false);
                    }}
                  >
                    <View>
                      <Text style={[styles.staffName, isSelected && { color: '#125EC9', fontWeight: 'bold' }]}>
                        {count === 1 ? `1 Month (${dayjs().format('MMMM YYYY')})` : `${count} Months (${dayjs().format('MMM YYYY')} - ${dayjs().add(count - 1, 'month').format('MMM YYYY')})`}
                      </Text>
                      <Text style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>
                        {monthsArr.map(m => dayjs(m).format('MMM')).join(', ')}
                      </Text>
                    </View>
                    {isSelected && <Text style={{ color: '#125EC9', fontWeight: 'bold', fontSize: 16 }}>✓</Text>}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>
      </Modal>

      {/* Day Rule Modal for Multiple Day Job (Exact Web Functionality) */}
      <Modal visible={showMultiDayRuleModal} transparent animationType="slide">
        <View style={styles.modalBg}>
          <View style={[styles.modalContent, { maxHeight: '85%' }]}>
            <View style={styles.modalTop}>
              <View>
                <Text style={styles.modalTitle}>Applicable Days & Rule</Text>
                <Text style={{ fontSize: 11, color: '#64748B' }}>Select when this activity repeats (Web match)</Text>
              </View>
              <TouchableOpacity onPress={() => setShowMultiDayRuleModal(false)}>
                <Text style={styles.closeModalText}>✕</Text>
              </TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} style={{ marginTop: 10 }}>
              {[
                { label: 'All Working Days (Mon - Sat)', value: 'ALL_DAYS', icon: '🏢' },
                { label: 'Weekdays Only (Mon - Fri)', value: 'MON_TO_FRI', icon: '💼' },
                { label: 'Every Monday', value: 'MON_ONLY', icon: '1️⃣' },
                { label: 'Every Tuesday', value: 'TUE_ONLY', icon: '2️⃣' },
                { label: 'Every Wednesday', value: 'WED_ONLY', icon: '3️⃣' },
                { label: 'Every Thursday', value: 'THU_ONLY', icon: '4️⃣' },
                { label: 'Every Friday', value: 'FRI_ONLY', icon: '5️⃣' },
                { label: 'Every Saturday', value: 'SAT_ONLY', icon: '6️⃣' },
                { label: 'Specific Date of Month', value: 'DATE_OF_MONTH', icon: '📌' },
              ].map(opt => {
                const curJob = multiJobs.find(j => j.id === activeJobIdForDayRule);
                const curRule = curJob?.dayRule || 'ALL_DAYS';
                const isSelected = opt.value === 'DATE_OF_MONTH'
                  ? String(curRule).startsWith('DATE_')
                  : curRule === opt.value;

                return (
                  <View key={opt.value}>
                    <TouchableOpacity
                      style={[styles.staffItem, isSelected && { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}
                      onPress={() => {
                        if (opt.value === 'DATE_OF_MONTH') {
                          if (!String(curRule).startsWith('DATE_')) {
                            updateMultiJob(activeJobIdForDayRule, 'dayRule', 'DATE_1');
                          }
                          // Keep modal open to choose date below or open date picker
                        } else {
                          updateMultiJob(activeJobIdForDayRule, 'dayRule', opt.value);
                          setShowMultiDayRuleModal(false);
                        }
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <Text style={{ fontSize: 16 }}>{opt.icon}</Text>
                        <Text style={[styles.staffName, isSelected && { color: '#125EC9', fontWeight: 'bold' }]}>
                          {opt.label}
                        </Text>
                      </View>
                      {isSelected ? (
                        <Text style={{ color: '#125EC9', fontWeight: 'bold', fontSize: 16 }}>✓</Text>
                      ) : (
                        <Text style={{ color: '#94A3B8', fontSize: 12 }}>Select</Text>
                      )}
                    </TouchableOpacity>

                    {/* If Specific Date of Month is selected, show 1 to 31 Day Picker Grid */}
                    {opt.value === 'DATE_OF_MONTH' && isSelected && (
                      <View style={styles.domInlineBox}>
                        <Text style={styles.domInlineTitle}>
                          Select Date of Month (1st - 31st):
                        </Text>
                        <View style={styles.domGrid}>
                          {Array.from({ length: 31 }, (_, i) => i + 1).map(d => {
                            const curDom = parseInt(String(curRule).replace('DATE_', ''), 10) || 1;
                            const isDomActive = curDom === d;
                            const suffix = d === 1 || d === 21 || d === 31 ? 'st' : d === 2 || d === 22 ? 'nd' : d === 3 || d === 23 ? 'rd' : 'th';
                            return (
                              <TouchableOpacity
                                key={d}
                                style={[styles.domCell, isDomActive && styles.domCellActive]}
                                onPress={() => {
                                  updateMultiJob(activeJobIdForDayRule, 'dayRule', `DATE_${d}`);
                                  setShowMultiDayRuleModal(false);
                                }}
                              >
                                <Text style={[styles.domCellText, isDomActive && styles.domCellTextActive]}>
                                  {d}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      </View>
                    )}
                  </View>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Direct Date of Month (1 - 31) Picker Modal */}
      <Modal visible={showDomPickerModal} transparent animationType="slide">
        <View style={styles.modalBg}>
          <View style={[styles.modalContent, { maxHeight: '60%' }]}>
            <View style={styles.modalTop}>
              <View>
                <Text style={styles.modalTitle}>Select Date of Month</Text>
                <Text style={{ fontSize: 11, color: '#64748B' }}>Choose recurring day (1st - 31st)</Text>
              </View>
              <TouchableOpacity onPress={() => setShowDomPickerModal(false)}>
                <Text style={styles.closeModalText}>✕</Text>
              </TouchableOpacity>
            </View>
            <View style={{ marginTop: 12 }}>
              <View style={styles.domGrid}>
                {Array.from({ length: 31 }, (_, i) => i + 1).map(d => {
                  const curJob = multiJobs.find(j => j.id === activeJobIdForDayRule);
                  const curRule = curJob?.dayRule || 'DATE_1';
                  const curDom = parseInt(String(curRule).replace('DATE_', ''), 10) || 1;
                  const isDomActive = curDom === d;
                  return (
                    <TouchableOpacity
                      key={d}
                      style={[styles.domCell, isDomActive && styles.domCellActive]}
                      onPress={() => {
                        updateMultiJob(activeJobIdForDayRule, 'dayRule', `DATE_${d}`);
                        setShowDomPickerModal(false);
                      }}
                    >
                      <Text style={[styles.domCellText, isDomActive && styles.domCellTextActive]}>
                        {d}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* Manage Titles Master Modal */}
      <Modal visible={showManageTitlesModal} transparent animationType="slide">
        <View style={styles.modalBg}>
          <View style={[styles.modalContent, { maxHeight: '75%' }]}>
            <View style={styles.modalTop}>
              <View>
                <Text style={styles.modalTitle}>Job Title Master</Text>
                <Text style={{ fontSize: 11, color: '#64748B' }}>Reusable job titles for single & multiple jobs</Text>
              </View>
              <TouchableOpacity onPress={() => setShowManageTitlesModal(false)}>
                <Text style={styles.closeModalText}>✕</Text>
              </TouchableOpacity>
            </View>

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, marginBottom: 12 }}>
              <TextInput
                style={[styles.input, { flex: 1, marginBottom: 0, height: 42 }]}
                placeholder="Enter new job title..."
                placeholderTextColor="#9CA3AF"
                value={newMasterTitleInput}
                onChangeText={setNewMasterTitleInput}
              />
              <TouchableOpacity
                style={{ backgroundColor: '#125EC9', paddingHorizontal: 16, justifyContent: 'center', alignItems: 'center', borderRadius: 8 }}
                onPress={handleCreateNewMasterTitle}
              >
                <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>+ Create</Text>
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1 }}>
              {masterTitles.length === 0 ? (
                <View style={{ padding: 20, alignItems: 'center' }}>
                  <Text style={{ color: '#94A3B8' }}>No master titles yet</Text>
                </View>
              ) : (
                masterTitles.map(t => (
                  <View key={t.id} style={[styles.staffItem, { justifyContent: 'space-between' }]}>
                    <Text style={styles.staffName}>{t.title}</Text>
                    <Text style={{ color: '#10B981', fontSize: 12, fontWeight: '600' }}>Active</Text>
                  </View>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  pdfDownloadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0F3B8C',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  pdfDownloadBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 12,
  },
  domInlineBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 10,
    marginTop: 6,
    marginBottom: 8,
  },
  domInlineTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 8,
  },
  domGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    justifyContent: 'flex-start',
  },
  domCell: {
    width: 38,
    height: 38,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  domCellActive: {
    backgroundColor: '#125EC9',
    borderColor: '#125EC9',
  },
  domCellText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
  },
  domCellTextActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  selectorInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  selectorInputText: {
    flex: 1,
    fontSize: 14,
    color: '#1F2937',
    fontWeight: '600',
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475467',
    marginBottom: 4,
  },
  inputDropdownIconBtn: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#F8FAFC',
    borderLeftWidth: 1,
    borderLeftColor: '#E2E8F0',
    borderTopRightRadius: 8,
    borderBottomRightRadius: 8,
  },
  microSelectorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  microSelectorText: {
    flex: 1,
    fontSize: 12,
    color: '#334155',
    fontWeight: '600',
  },
  cancelActionBtn: {
    flex: 1,
    backgroundColor: '#F1F5F9',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  cancelActionBtnText: {
    color: '#475467',
    fontWeight: '700',
    fontSize: 14,
  },

  creationToggleBar: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    padding: 3,
    marginBottom: 14,
  },
  creationToggleBtn: {
    flex: 1,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  creationToggleBtnActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 2,
  },
  creationToggleText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#64748B',
  },
  creationToggleTextActive: {
    color: '#125EC9',
    fontWeight: '800',
  },
  multiMonthCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 10,
  },
  monthSelectorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  checkboxBox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: '#94A3B8',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  checkboxBoxActive: {
    backgroundColor: '#125EC9',
    borderColor: '#125EC9',
  },
  multiJobCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 2,
    elevation: 1,
  },
  multiJobBadge: {
    backgroundColor: '#E0F2FE',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  multiJobBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#0369A1',
  },
  addJobDashedBtn: {
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#93C5FD',
    backgroundColor: '#F0F9FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  addJobDashedText: {
    color: '#0284C7',
    fontWeight: '700',
    fontSize: 13,
  },


  inputRowContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    marginBottom: 4,
  },
  inputInner: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#1F2937',
  },
  titleChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  titleChipActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#93C5FD',
  },
  titleChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475467',
  },
  titleChipTextActive: {
    color: '#125EC9',
    fontWeight: '700',
  },
  dropdownListBox: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    marginTop: 4,
    elevation: 3,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  dropdownListItem: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  dropdownListItemText: {
    fontSize: 13,
    color: '#1E293B',
    fontWeight: '500',
  },


  activityListItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1,
  },
  listItemStatusIndicator: {
    width: 5,
    alignSelf: 'stretch',
  },
  listItemMain: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  listItemHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  listItemTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1E293B',
    flexShrink: 1,
  },
  listItemSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  microBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
  microBadgeText: {
    fontSize: 9.5,
    fontWeight: '700',
  },
  listItemDateText: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '500',
    marginLeft: 2,
  },
  listItemRightCol: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingRight: 10,
    paddingLeft: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  microStatusPill: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  microStatusPillText: {
    fontSize: 10,
    fontWeight: '700',
  },
  chevronIcon: {
    fontSize: 18,
    color: '#94A3B8',
    fontWeight: 'bold',
    marginLeft: 2,
  },

  // Detail Modal Styles
  detailModalBg: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  detailModalCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    height: '82%',
    maxHeight: '90%',
    padding: 18,
    paddingBottom: Platform.OS === 'ios' ? 34 : 20,
  },
  detailModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingBottom: 12,
    marginBottom: 12,
  },
  detailModalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#1E293B',
    marginBottom: 6,
  },
  detailModalBadges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    alignItems: 'center',
  },
  detailModalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailModalCloseText: {
    fontSize: 15,
    color: '#64748B',
    fontWeight: '700',
  },
  detailMetaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  detailMetaBox: {
    flex: 1,
    minWidth: '46%',
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    padding: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  detailMetaLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748B',
    marginBottom: 2,
  },
  detailMetaValue: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1E293B',
  },
  detailSection: {
    marginBottom: 14,
  },
  detailSectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475467',
    textTransform: 'uppercase',
    marginBottom: 6,
    letterSpacing: 0.5,
  },
  detailSectionBody: {
    fontSize: 13,
    color: '#334155',
    lineHeight: 19,
    backgroundColor: '#F8FAFC',
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  detailRemarksBox: {
    backgroundColor: '#FFFBEB',
    padding: 10,
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#F59E0B',
  },
  detailRemarksText: {
    fontSize: 13,
    color: '#92400E',
    fontStyle: 'italic',
  },
  detailStatusGrid: {
    flexDirection: 'row',
    gap: 6,
  },
  detailStatusBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailStatusBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475467',
  },
  detailActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
    marginBottom: 10,
  },
  detailActionBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailActionBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
  },

    rangeModalCard: {
    width: '90%',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 8,
  },
  rangeOptionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    gap: 12,
  },
  rangeOptionItemActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#93C5FD',
  },
  rangeOptionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1E293B',
  },
  rangeOptionTitleActive: {
    color: '#125EC9',
  },
  rangeOptionSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  calendarBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  calendarBtnActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#125EC9',
    borderWidth: 1.5,
  },
  dateFilterContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 6,
    gap: 10,
  },
  todayBtn: {
    paddingHorizontal: 14,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  todayBtnActive: {
    backgroundColor: '#125EC9',
    borderColor: '#125EC9',
  },
  todayBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475467',
  },
  todayBtnTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  dateRangeCapsule: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    height: 36,
    paddingHorizontal: 4,
  },
  dateRangeCapsuleActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
  },
  dateNavArrowBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateNavArrowText: {
    fontSize: 20,
    fontWeight: '700',
    color: '#475467',
    lineHeight: 22,
  },
  dateNavCenterBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateNavText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  dateNavTextActive: {
    color: '#125EC9',
  },

  screen: { flex: 1, backgroundColor: '#F9FAFB' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 30,
    paddingBottom: 30,
    borderBottomWidth: 1,
    borderBottomColor: '#B3B3B3',
    backgroundColor: '#ffffff',
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 6,
    elevation: 3,
  },
  backBtn: { flexDirection: 'row', alignItems: 'center' },
  backIcon: { width: 18, height: 12, marginRight: 10, tintColor: '#125EC9' },
  headerTitle: { fontSize: 18, color: '#454545', fontFamily: 'Inter_600SemiBold' },

  tabBarWrapper: {
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    flexGrow: 0,
  },
  tabBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 10,
    gap: 8,
  },
  tab: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  activeTab: {
    backgroundColor: '#125EC9',
    borderColor: '#125EC9',
  },
  tabText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#6B7280',
    textTransform: 'uppercase',
  },
  activeTabText: {
    color: '#fff',
  },
  list: { padding: 16 },
  activityCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    elevation: 2,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 8,
  },
  cardHeader: { marginBottom: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  timeCluster: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F3F4F6', alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 },
  timeIcon: { width: 12, height: 12, tintColor: '#125EC9', marginRight: 6 },
  meetingTime: { fontSize: 12, color: '#125EC9', fontWeight: '700' },
  cardInfo: { marginBottom: 12 },
  cardHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  title: { fontSize: 16, fontWeight: '700', color: '#1F2937', flex: 1, marginRight: 8 },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  statusBadgeText: { fontSize: 11, fontWeight: '700' },
  desc: { fontSize: 14, color: '#4B5563', marginTop: 4 },
  remarksBox: {
    marginTop: 10,
    padding: 10,
    backgroundColor: '#F3F4F6',
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#D1D5DB'
  },
  remarksLabel: { fontSize: 11, fontWeight: 'bold', color: '#6B7280', marginBottom: 2 },
  remarksText: { fontSize: 13, color: '#374151', fontStyle: 'italic' },
  tatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    backgroundColor: '#EBF3FF',
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  tatLabel: { fontSize: 11, fontWeight: '700', color: '#125EC9', marginRight: 4 },
  tatValue: { fontSize: 12, fontWeight: '700', color: '#125EC9' },
  statusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  statusBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#fff',
  },
  statusBtnText: { fontSize: 12, color: '#4B5563', fontWeight: '500' },

  cornerShareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EBF3FF',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  shareIconMini: {
    width: 12,
    height: 12,
    tintColor: '#125EC9',
    marginRight: 4,
  },
  shareBtnTextMini: {
    fontSize: 11,
    fontWeight: '700',
    color: '#125EC9',
  },

  empty: { textAlign: 'center', marginTop: 100, color: '#9CA3AF', fontSize: 15 },
  modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  modalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    paddingBottom: 40,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 10,
  },
  modalTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  modalTitle: { fontSize: 20, fontWeight: 'bold', color: '#111827' },
  closeModalText: { fontSize: 22, color: '#6B7280' },
  input: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
    fontSize: 15,
    color: '#111827',
    backgroundColor: '#F9FAFB',
  },
  saveBtn: { backgroundColor: '#125EC9', paddingVertical: 16, borderRadius: 12, alignItems: 'center', marginTop: 8 },
  saveBtnText: { color: '#fff', fontSize: 16, fontWeight: 'bold' },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 30,
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#125EC9',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 8,
    shadowColor: '#125EC9',
    shadowOpacity: 0.3,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  pickerBtn: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
    backgroundColor: '#F9FAFB',
  },
  pickerLabel: {
    fontSize: 12,
    color: '#6B7280',
    marginBottom: 4,
    fontWeight: '600',
  },
  pickerValue: {
    fontSize: 15,
    color: '#111827',
    fontWeight: '700',
  },
  customPickerOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 30,
  },
  customPickerBox: {
    width: '100%',
    backgroundColor: '#fff',
    borderRadius: 24,
    padding: 24,
    elevation: 20,
  },
  pickerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#111827',
    textAlign: 'center',
    marginBottom: 20,
  },
  pickerColumns: {
    flexDirection: 'row',
    height: 200,
    gap: 10,
  },
  pickerCol: {
    flex: 1,
    alignItems: 'center',
  },
  colLabel: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#9CA3AF',
    marginBottom: 8,
    letterSpacing: 1,
  },
  colScroll: {
    width: '100%',
    borderWidth: 1,
    borderColor: '#F3F4F6',
    borderRadius: 12,
  },
  colItem: {
    paddingVertical: 12,
    alignItems: 'center',
  },
  colItemSel: {
    backgroundColor: '#125EC9',
  },
  colItemText: {
    fontSize: 16,
    color: '#4B5563',
    fontWeight: '600',
  },
  colItemTextSel: {
    color: '#fff',
  },
  periodBox: {
    width: '100%',
    gap: 10,
  },
  periodBtn: {
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
  },
  periodBtnSel: {
    backgroundColor: '#125EC9',
    borderColor: '#125EC9',
  },
  periodBtnText: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#4B5563',
  },
  periodBtnTextSel: {
    color: '#fff',
  },
  pickerFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
    marginTop: 24,
  },
  cancelBtn: {
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  cancelBtnText: {
    color: '#6B7280',
    fontSize: 15,
    fontWeight: '600',
  },
  confirmBtn: {
    backgroundColor: '#125EC9',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 12,
  },
  confirmBtnText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
  fabText: {
    color: '#fff',
    fontSize: 32,
    marginTop: -4, // Offset for visual centering of '+'
  },
  inputError: { borderColor: '#DC2626', backgroundColor: '#FFF5F5' },
  statusModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  statusModalContent: {
    width: '100%',
    maxWidth: 320,
    backgroundColor: '#fff',
    borderRadius: 24,
    padding: 24,
  },
  statusModalTitle: {
    fontSize: 18,
    fontFamily: 'Inter_700Bold',
    color: '#111827',
    textAlign: 'center',
  },
  statusSubTitle: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    marginBottom: 20,
    marginTop: 4,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  statusCancelBtn: {
    marginTop: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  statusCancelText: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
    color: '#DC2626',
  },
  sectionHeading: { fontSize: 14, fontWeight: '700', color: '#6B7280', marginBottom: 12, textTransform: 'uppercase' },
  staffList: { gap: 8 },
  staffItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#F3F4F6',
    backgroundColor: '#fff',
    marginBottom: 8,
  },
  staffInfo: { flexDirection: 'row', alignItems: 'center' },
  staffName: { fontSize: 15, fontWeight: '700', color: '#111827' },
  staffRole: { fontSize: 12, color: '#6B7280' },
  avatarMini: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#125EC9', justifyContent: 'center', alignItems: 'center' },
  avatarText: { color: '#fff', fontSize: 10, fontWeight: 'bold' },
  editBtn: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    backgroundColor: '#EBF3FF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#125EC9',
  },
  editBtnText: {
    fontSize: 11,
    color: '#125EC9',
    fontWeight: '700',
  },
  paginationContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
    marginHorizontal: 30,
    marginVertical: 20,
    borderRadius: 30,
    paddingVertical: 10,
    paddingHorizontal: 15,
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    marginBottom: 100,
  },
  pageBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#EEF2FF',
  },
  pageBtnText: {
    color: '#125EC9',
    fontSize: 13,
    fontWeight: '700',
  },
  pageBtnDisabled: {
    backgroundColor: '#F3F4F6',
    opacity: 0.5,
  },
  pageBtnTextDisabled: {
    color: '#9CA3AF',
  },
  pageIndicator: {
    marginHorizontal: 15,
    fontSize: 14,
    color: '#1F2937',
    fontWeight: '700',
  },
  scopePill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  scopePillActive: {
    backgroundColor: '#125EC9',
    borderColor: '#125EC9',
  },
  scopePillText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4B5563',
  },
  scopePillTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
});
