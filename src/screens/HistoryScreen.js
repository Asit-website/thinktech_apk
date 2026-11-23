import React, { useEffect, useMemo, useState } from 'react';
import { SafeAreaView, View, Text, StyleSheet, TouchableOpacity, Image, ScrollView, Modal, Pressable, LayoutAnimation, Platform, UIManager, ActivityIndicator, Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import BottomNav from '../components/BottomNav';
import { getAttendanceHistory, getMe } from '../config/api';

export default function HistoryScreen({ navigation }) {
  const [month, setMonth] = useState(null); // { label, value: 'YYYY-MM' }
  const [showMonth, setShowMonth] = useState(false);
  const [expanded, setExpanded] = useState({});
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState(null);
  const [personName, setPersonName] = useState('');
  const [staffStartMonth, setStaffStartMonth] = useState(null);

  useEffect(() => {
    if (Platform.OS === 'android' && UIManager && UIManager.setLayoutAnimationEnabledExperimental) {
      UIManager.setLayoutAnimationEnabledExperimental(true);
    }
  }, []);

  const months = useMemo(() => {
    const now = new Date();
    const start = staffStartMonth ? new Date(staffStartMonth.getFullYear(), staffStartMonth.getMonth(), 1) : null;
    const list = [];
    let d = new Date(now.getFullYear(), now.getMonth(), 1);
    while (true) {
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const label = d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
      list.push({ label, value: `${yyyy}-${mm}` });
      // stop if next prev is before staff start
      const prev = new Date(d.getFullYear(), d.getMonth() - 1, 1);
      if (start && (prev < start || prev.getTime() === start.getTime())) {
        list.push({ label: start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }), value: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}` });
        break;
      }
      d = prev;
      // safety cap at 36 months
      if (list.length > 36) break;
    }
    return list;
  }, [staffStartMonth]);

  useEffect(() => {
    if (!month && months.length) setMonth(months[0]);
  }, [month, months]);

  useEffect(() => {
    (async () => {
      try {
        const u = await AsyncStorage.getItem('user');
        const parsed = u ? JSON.parse(u) : null;
        setPersonName(parsed?.name ? String(parsed.name) : (parsed?.phone ? String(parsed.phone) : ''));
      } catch (e) {
        setPersonName('');
      }
    })();
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const me = await getMe();
        const user = me?.success ? me.user : null;
        if (user) {
          const candidates = [user?.profile?.dateOfJoining, user?.createdAt, user?.profile?.createdAt].filter(Boolean);
          for (const c of candidates) {
            const d = new Date(c);
            if (!Number.isNaN(d.getTime())) {
              setStaffStartMonth(new Date(d.getFullYear(), d.getMonth(), 1));
              break;
            }
          }
        }
      } catch (_) { }
    })();
  }, []);

  const loadHistory = async (monthValue) => {
    setLoading(true);
    try {
      const res = await getAttendanceHistory(monthValue);
      if (res?.success) {
        setHistory(res);
      } else {
        Alert.alert(res?.message || 'Failed to load history');
      }
    } catch (e) {
      Alert.alert('Failed to load history');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (month?.value) loadHistory(month.value);
  }, [month?.value]);

  // color mapping for chips to match ss1 palette
  const tokenBgStyle = (label) => {
    const map = {
      // requested order background:
      // Present -> #D9EFFF, Absent -> #FFFFFF, HalfDay -> #FFFFFF, Leave -> #FFFFFF, Overtime -> #CFF6FF
      Present: '#D9EFFF',
      Absent: '#FFFFFF',
      'Half Day': '#FFFFFF',
      HalfDay: '#FFFFFF',
      Leave: '#FFFFFF',
      Overtime: '#CFF6FF',
      Holiday: '#FFFDC4',
      'Weekly Off': '#F3F4F6',
      // fallback mappings
      Late: '#F2E8FF',
      Penalty: '#FFE2E2',
      Hours: '#E8F2FF',
      'Check In': '#E8F5E9',
      'Check Out': '#FFEBEE',
    };
    const bg = map[label] || '#F3F4F6';
    return { backgroundColor: bg, borderWidth: 1, borderColor: '#E6EEFF' };
  };

  // progress bar data/colors
  const progressData = useMemo(() => {
    const s = history?.summary;
    if (!s) return [];
    return [
      { x: 'Present', y: Number(s.present || 0) },
      { x: 'Absent', y: Number(s.absent || 0) },
      { x: 'HalfDay', y: Number(s.halfDay || 0) },
      { x: 'Leave', y: Number(s.leave || 0) },
      { x: 'Overtime', y: Number(s.overtime || 0) },
      { x: 'Holiday', y: Number(s.holiday || 0) },
      { x: 'Weekly Off', y: Number(s.weeklyOff || 0) },
    ];
  }, [history?.summary]);
  const progressColors = ['#0090F6', '#CA0000', '#999400', '#9500F8', '#007B80', '#FFAB00', '#6B7280'];

  const formatDurationHM = (sec) => {
    const s = Math.max(0, Number(sec || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (h === 0 && m === 0) return '0h 00m';
    if (h === 0) return `${m}m`;
    return `${h}h ${String(m).padStart(2, '0')}m`;
  };

  const labelForShortDate = (iso) => {
    if (!iso) return '';
    const [y, m, dt] = String(iso).slice(0, 10).split('-').map(Number);
    const d = new Date(y, m - 1, dt);
    return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short' });
  };

  const weeklyData = useMemo(() => {
    const days = Array.isArray(history?.days) ? history.days : [];
    if (!days.length) return { weeks: [], totalMonthSeconds: 0, avgWeeklySeconds: 0 };

    const todayStr = new Date().toISOString().slice(0, 10);
    const weeks = [];
    let currentWeek = null;
    let weekNum = 1;

    days.forEach((d) => {
      const [y, m, dt] = String(d.date).slice(0, 10).split('-').map(Number);
      const dateObj = new Date(y, m - 1, dt);
      const dayOfWeek = dateObj.getDay(); // 0 is Sunday, 1 is Monday

      if (!currentWeek) {
        currentWeek = {
          weekNumber: weekNum,
          startDate: d.date,
          endDate: d.date,
          totalSeconds: 0,
          workDaysCount: 0,
          days: [],
          isCurrentWeek: false
        };
        weeks.push(currentWeek);
      }

      currentWeek.endDate = d.date;
      currentWeek.days.push(d);

      if (d.date === todayStr) {
        currentWeek.isCurrentWeek = true;
      }

      const sec = Number(
        d.totalDurationSeconds ||
        d.workingSeconds ||
        (Number(d.totalWorkHours || 0) > 0 ? Number(d.totalWorkHours) * 3600 : 0) ||
        0
      );
      currentWeek.totalSeconds += sec;

      if (['PRESENT', 'HALF_DAY', 'OVERTIME'].includes(String(d.dayStatus || '').toUpperCase()) || sec > 0) {
        currentWeek.workDaysCount++;
      }

      if (dayOfWeek === 0) {
        weekNum++;
        currentWeek = null;
      }
    });

    const totalMonthSeconds = weeks.reduce((sum, w) => sum + w.totalSeconds, 0);
    const activeWeeks = weeks.filter(w => w.totalSeconds > 0);
    const avgWeeklySeconds = activeWeeks.length > 0 ? Math.round(totalMonthSeconds / activeWeeks.length) : 0;

    return { weeks, totalMonthSeconds, avgWeeklySeconds };
  }, [history?.days]);

  const workDays = useMemo(() => {
    const days = Array.isArray(history?.days) ? history.days : [];

    const formatTime = (isoString) => {
      if (!isoString) return '--:--';
      try {
        const date = new Date(isoString);
        if (isNaN(date.getTime())) return '--:--';
        let hours = date.getHours();
        const minutes = date.getMinutes();
        const ampm = hours >= 12 ? 'PM' : 'AM';
        hours = hours % 12;
        hours = hours ? hours : 12;
        const minutesStr = minutes < 10 ? '0' + minutes : minutes;
        return `${hours}:${minutesStr} ${ampm}`;
      } catch (e) {
        return '--:--';
      }
    };

    const toHM = (sec) => {
      const s = Math.max(0, Number(sec || 0));
      const h = Math.floor(s / 3600);
      const m = Math.floor((s % 3600) / 60);
      const remainingSecs = s % 60;

      if (h === 0 && m === 0 && remainingSecs > 0) {
        return `${remainingSecs} sec`;
      }
      if (h === 0 && m > 0) {
        return remainingSecs > 0 ? `${m} min ${remainingSecs} sec` : `${m} min`;
      }
      if (h > 0) {
        return remainingSecs > 0 ? `${h} hr ${m} min ${remainingSecs} sec` : `${h} hr ${m} min`;
      }
      return `${h}:${String(m).padStart(2, '0')}`;
    };

    const labelForDate = (iso) => {
      const d = new Date(`${iso}T00:00:00`);
      return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short' });
    };

    return days
      .filter((d) => d.dayStatus !== 'NA')
      .slice()
      .reverse()
      .map((d) => {
        const tokens = [];
        const workedSeconds = Number(
          d.totalDurationSeconds
          || d.workingSeconds
          || (Number(d.totalWorkHours || 0) > 0 ? Number(d.totalWorkHours) * 3600 : 0)
          || 0
        );

        if (d.dayStatus === 'PRESENT') tokens.push({ t: 'Present', v: toHM(workedSeconds) });
        if (d.dayStatus === 'OVERTIME') tokens.push({ t: 'Overtime', v: toHM(workedSeconds) });
        if (d.dayStatus === 'HALF_DAY') tokens.push({ t: 'Half Day', v: toHM(workedSeconds) });
        if (d.dayStatus === 'ABSENT') tokens.push({ t: 'Absent', v: '1' });
        if (d.dayStatus === 'LEAVE') tokens.push({ t: 'Leave', v: d.leaveType || 'Leave' });
        if (d.dayStatus === 'HOLIDAY') tokens.push({ t: 'Holiday', v: 'Paid' });
        if (d.dayStatus === 'WEEKLY_OFF') tokens.push({ t: 'Weekly Off', v: 'Off' });

        if (d.punchedInAt) {
          tokens.push({ t: 'Check In', v: formatTime(d.punchedInAt) });
        }
        if (d.punchedOutAt) {
          tokens.push({ t: 'Check Out', v: formatTime(d.punchedOutAt) });
        }

        if (d.latePunchInMinutes > 0) tokens.push({ t: 'Late', v: `${d.latePunchInMinutes} min` });
        else if (d.isPenaltyDay) tokens.push({ t: 'Late', v: 'Penalty' });
        else if (d.isLate) tokens.push({ t: 'Late', v: 'arrival' });

        if (d.reason && (d.isLate || d.dayStatus === 'ABSENT')) {
          // If we have a specific reason (like late penalty) show it as a token if not already
          if (!d.isPenaltyDay && !d.isLate) tokens.push({ t: 'Note', v: d.reason });
        }

        if (Number(d.breakSeconds || 0) > 0) tokens.push({ t: 'Break', v: toHM(d.breakSeconds) });

        return { date: labelForDate(d.date), tokens };
      });
  }, [history?.days]);

  const toggleExpanded = (date) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpanded(prev => ({ ...prev, [date]: !prev[date] }));
  };

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={[styles.backBtn, { flexDirection: 'row', alignItems: 'center', height: 70 }]}>
          <Image source={require('../assets/arrow.png')} style={{ width: 18, height: 12, marginRight: 8 }} />
          <Text style={styles.headerTitle}>History</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {/* Person and Month row */}
        <View style={styles.personCard}>
          <TouchableOpacity
            onPress={() => {
              const list = months;
              const i = list.findIndex((m) => m.value === month?.value);
              const nextIdx = Math.max(0, i - 1);
              setMonth(list[nextIdx]);
            }}
            style={styles.monthArrow}
            activeOpacity={0.7}
          >
            <Image source={require('../assets/chevron-up.png')} style={{ width: 12, height: 12 }} />
          </TouchableOpacity>

          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={styles.personName}>{personName || ' '}</Text>
            <TouchableOpacity onPress={() => setShowMonth(true)} activeOpacity={0.8}>
              <Text style={styles.monthText}>{month?.label || ''}</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            onPress={() => {
              const list = months;
              const i = list.findIndex((m) => m.value === month?.value);
              const nextIdx = Math.min(list.length - 1, i + 1);
              setMonth(list[nextIdx]);
            }}
            style={styles.monthArrow}
            activeOpacity={0.7}
          >
            <Image source={require('../assets/chevron-up (2).png')} style={{ width: 12, height: 12 }} />
          </TouchableOpacity>
        </View>

        {/* Stats grid */}
        <View style={styles.statsGrid}>
          {[
            { label: 'Present', value: String(history?.summary?.present ?? 0), bg: '#D9EFFF', cl: '#0090F6' },
            { label: 'Absent', value: String(history?.summary?.absent ?? 0), bg: '#FFE2E2', cl: '#CA0000' },
            { label: 'HalfDay', value: String(history?.summary?.halfDay ?? 0), bg: '#FFFDC4', cl: '#999400' },
            { label: 'Leave', value: String(history?.summary?.leave ?? 0), bg: '#EBDFFF', cl: '#9500F8' },
            { label: 'Weekly Off', value: String(history?.summary?.weeklyOff ?? 0), bg: '#F3F4F6', cl: '#6B7280' },
            { label: 'Holiday', value: String(history?.summary?.holiday ?? 0), bg: '#FFFDC4', cl: '#FFAB00' },
            { label: 'Overtime', value: String(history?.summary?.overtime ?? 0), bg: '#CFF6FF', cl: '#007B80' },
            { label: 'Late', value: String(history?.summary?.lateCount ?? 0), bg: '#F2E8FF', cl: '#9500F8' },
            ...(history?.summary?.isRmo ? [
              { label: 'Worked Hours', value: `${Number(history?.summary?.totalWorkHours || 0).toFixed(1)} hrs`, bg: '#E8F2FF', cl: '#0090F6' }
            ] : [])
          ].map((s) => (
            <View key={s.label} style={[styles.statCard, { backgroundColor: s.bg, color: s.cl }]}>
              <Text style={[styles.statLabel, { color: s.cl }]}>{s.label}</Text>
              <Text style={[styles.statValue, { color: s.cl }]}>{s.value}</Text>
            </View>
          ))}
        </View>

        {loading ? (
          <View style={{ paddingVertical: 12 }}>
            <ActivityIndicator />
          </View>
        ) : null}

        {/* Weekly Working Hours */}
        <View style={styles.section}>
          <View style={styles.weeklyHeaderRow}>
            <Text style={styles.sectionTitle}>Weekly Working Hours</Text>
            {weeklyData.totalMonthSeconds > 0 && (
              <View style={styles.totalBadge}>
                <Text style={styles.totalBadgeText}>
                  Total: {formatDurationHM(weeklyData.totalMonthSeconds)}
                </Text>
              </View>
            )}
          </View>

          {weeklyData.weeks.length > 0 ? (
            <View style={styles.weeklyContainer}>
              {weeklyData.weeks.map((w) => {
                const targetHours = 48;
                const pct = Math.min(100, Math.round((w.totalSeconds / (targetHours * 3600)) * 100));
                const rangeLabel = w.startDate === w.endDate
                  ? labelForShortDate(w.startDate)
                  : `${labelForShortDate(w.startDate)} - ${labelForShortDate(w.endDate)}`;
                const hoursNum = (w.totalSeconds / 3600).toFixed(1);
                const avgDaily = w.workDaysCount > 0
                  ? `${(w.totalSeconds / 3600 / w.workDaysCount).toFixed(1)} hrs/day`
                  : '0 hrs/day';

                return (
                  <View
                    key={w.weekNumber}
                    style={[
                      styles.weeklyCard,
                      w.isCurrentWeek && styles.weeklyCardActive
                    ]}
                  >
                    {/* Top Row: Week X and optional This Week badge */}
                    <View style={styles.weeklyCardTop}>
                      <Text style={styles.weeklyCardTitle}>Week {w.weekNumber}</Text>
                      {w.isCurrentWeek && (
                        <View style={styles.currentWeekTag}>
                          <Text style={styles.currentWeekTagText}>This Week</Text>
                        </View>
                      )}
                    </View>

                    {/* Date Range */}
                    <Text style={styles.weeklyCardRange} numberOfLines={1}>{rangeLabel}</Text>

                    {/* Middle: Hours + Work Days */}
                    <View style={{ marginVertical: 6 }}>
                      <Text style={[styles.weeklyHoursText, w.isCurrentWeek && { color: '#0090F6' }]}>
                        {formatDurationHM(w.totalSeconds)}
                      </Text>
                      <Text style={styles.weeklyWorkDaysText}>{w.workDaysCount} days worked</Text>
                    </View>

                    {/* Progress bar */}
                    <View style={styles.weeklyBarTrack}>
                      <View
                        style={[
                          styles.weeklyBarFill,
                          {
                            width: `${Math.max(pct, w.totalSeconds > 0 ? 3 : 0)}%`,
                            backgroundColor: w.totalSeconds >= 36 * 3600 ? '#10B981' : '#0090F6'
                          }
                        ]}
                      />
                    </View>

                    {/* Bottom Row */}
                    <View style={styles.weeklyCardBottom}>
                      <Text style={styles.weeklySubText}>{hoursNum} hrs</Text>
                      <Text style={styles.weeklySubText}>{avgDaily}</Text>
                    </View>
                  </View>
                );
              })}
            </View>
          ) : (
            <View style={styles.emptyWeeklyCard}>
              <Text style={{ color: '#6B7280', fontFamily: 'Inter_400Regular' }}>
                {loading ? 'Loading weekly hours...' : 'No weekly data available'}
              </Text>
            </View>
          )}
        </View>

        {/* Activity analysis with progress bars */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Activity analysis</Text>
          <View style={styles.progressCard}>
            {progressData && progressData.length > 0 ? (
              <View style={styles.progressContainer}>
                {progressData.map((item, index) => {
                  const total = progressData.reduce((sum, i) => sum + i.y, 0);
                  const percentage = total > 0 ? (item.y / total) * 100 : 0;
                  return (
                    <View key={item.x} style={styles.progressItem}>
                      <View style={styles.progressHeader}>
                        <Text style={styles.progressLabel}>{item.x}</Text>
                        <Text style={styles.progressValue}>{item.y} days</Text>
                      </View>
                      <View style={styles.progressBarContainer}>
                        <View
                          style={[
                            styles.progressBar,
                            {
                              backgroundColor: progressColors[index],
                              width: `${Math.max(percentage, 2)}%` // Minimum 2% width for visibility
                            }
                          ]}
                        />
                      </View>
                      <Text style={styles.progressPercentage}>{percentage.toFixed(1)}%</Text>
                    </View>
                  );
                })}
              </View>
            ) : (
              <View style={{ alignItems: 'center', justifyContent: 'center', height: 120 }}>
                <Text style={{ color: '#6B7280', fontFamily: 'Inter_500Medium', textAlign: 'center' }}>
                  {loading ? 'Loading...' : 'No attendance data available'}
                </Text>
              </View>
            )}
          </View>
        </View>

        {/* Work days list */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Daily details</Text>
          {workDays.map((d) => {
            const isOpen = expanded[d.date];
            return (
              <View key={d.date} style={styles.workItem}>
                <TouchableOpacity
                  style={styles.workHeader}
                  onPress={() => toggleExpanded(d.date)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.workDate}>{d.date}</Text>
                  {/* <Image 
                    source={require('../assets/chevron-down.png')} 
                    style={[styles.chevron, { transform: [{ rotate: isOpen ? '180deg' : '0deg' }] }]} 
                  /> */}
                </TouchableOpacity>
                {isOpen && d.tokens.length > 0 && (
                  <View style={styles.tokenRow}>
                    {d.tokens.map((t) => (
                      <View key={t.t} style={[styles.token, tokenBgStyle(t.t)]}>
                        <Text style={styles.tokenTitle}>{t.t}</Text>
                        <Text style={[styles.tokenValue, t.v.length > 20 ? { fontSize: 10 } : null]}>{t.v}</Text>
                      </View>
                    ))}
                  </View>
                )}
                {isOpen && d.tokens.length === 0 && (
                  <View style={styles.tokenRow}>
                    <Text style={{ color: '#6B7280', fontFamily: 'Inter_400Regular' }}>No details</Text>
                  </View>
                )}
              </View>
            );
          })}
        </View>

        <View style={{ height: 32 }} />
      </ScrollView>

      {/* Month select modal */}
      <Modal visible={showMonth} transparent animationType="fade" onRequestClose={() => setShowMonth(false)}>
        <View style={styles.modalContainer}>
          <Pressable style={styles.modalBackdrop} onPress={() => setShowMonth(false)} />
          <View style={styles.modalSheet}>
            {months.map((m) => (
              <TouchableOpacity key={m.value} style={styles.modalRow} onPress={() => { setMonth(m); setShowMonth(false); }}>
                <Text style={styles.modalText}>{m.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </Modal>
      <BottomNav navigation={navigation} activeKey="history" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#ffffff' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start',
    paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10,
    marginLeft: 5, marginRight: 5,
    borderBottomWidth: 1, borderBottomColor: '#B3B3B3',
    backgroundColor: '#ffffff',
    shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 6, elevation: 6,
  },
  backBtn: { paddingTop: 6, paddingBottom: 6 },
  headerTitle: { fontSize: 18, color: '#454545', fontFamily: 'Inter_600SemiBold' },

  content: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 120 },

  personCard: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12, marginBottom: 12,
  },
  personName: { fontFamily: 'Inter_600SemiBold', color: '#1f2c3a', marginBottom: 6 },
  monthRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  monthSwitcher: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 2 },
  monthArrow: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#F3F4F6' },
  monthCenter: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#E6EEFF', backgroundColor: '#FFFFFF', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  monthText: { fontFamily: 'Inter_400Regular', color: '#6B7280', fontSize: 12 },

  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 12 },
  statCard: {
    width: '30%', minWidth: 90, paddingVertical: 12, borderRadius: 10,
    alignItems: 'center', justifyContent: 'center',
  },
  statValue: { fontFamily: 'Inter_700Bold', color: '#1f2c3a', marginBottom: 4, fontSize: 16, marginTop: 4 },
  statLabel: { fontFamily: 'Inter_400Regular', color: '#6B7280', fontSize: 10 },

  section: { marginTop: 8, marginBottom: 12 },
  sectionTitle: { fontFamily: 'Inter_500Medium', color: '#454545', marginBottom: 8, fontSize: 13 },
  weeklyHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  totalBadge: {
    backgroundColor: '#E8F2FF',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#CBE2FF',
  },
  totalBadgeText: {
    fontFamily: 'Inter_600SemiBold',
    color: '#0090F6',
    fontSize: 12,
  },
  weeklyContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 10,
  },
  weeklyCard: {
    width: '48.5%',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E6EEFF',
    padding: 12,
    shadowColor: '#000',
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  weeklyCardActive: {
    borderColor: '#0090F6',
    backgroundColor: '#F7FAFF',
  },
  weeklyCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 2,
  },
  weeklyCardTitle: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
    color: '#1f2c3a',
  },
  currentWeekTag: {
    backgroundColor: '#0090F6',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
  currentWeekTagText: {
    fontFamily: 'Inter_600SemiBold',
    color: '#FFFFFF',
    fontSize: 9,
  },
  weeklyCardRange: {
    fontFamily: 'Inter_400Regular',
    fontSize: 11,
    color: '#6B7280',
  },
  weeklyHoursText: {
    fontFamily: 'Inter_700Bold',
    fontSize: 16,
    color: '#1f2c3a',
  },
  weeklyWorkDaysText: {
    fontFamily: 'Inter_400Regular',
    fontSize: 10,
    color: '#6B7280',
    marginTop: 2,
  },
  weeklyBarTrack: {
    height: 5,
    backgroundColor: '#F3F4F6',
    borderRadius: 3,
    overflow: 'hidden',
    marginTop: 4,
    marginBottom: 6,
  },
  weeklyBarFill: {
    height: '100%',
    borderRadius: 3,
  },
  weeklyCardBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  weeklySubText: {
    fontFamily: 'Inter_400Regular',
    fontSize: 10,
    color: '#9CA3AF',
  },
  emptyWeeklyCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E6EEFF',
    padding: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },

  // Progress bar styles
  progressCard: {
    padding: 16,
    backgroundColor: '#fff',
    marginTop: 8,
    marginBottom: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E6EEFF',
  },
  progressContainer: { gap: 16 },
  progressItem: { gap: 8 },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  progressLabel: {
    fontFamily: 'Inter_500Medium',
    color: '#1f2c3a',
    fontSize: 14
  },
  progressValue: {
    fontFamily: 'Inter_600SemiBold',
    color: '#1f2c3a',
    fontSize: 14
  },
  progressBarContainer: {
    height: 8,
    backgroundColor: '#F3F4F6',
    borderRadius: 4,
    overflow: 'hidden'
  },
  progressBar: {
    height: '100%',
    borderRadius: 4,
    minWidth: 2, // Ensure minimum visibility
  },
  progressPercentage: {
    fontFamily: 'Inter_400Regular',
    color: '#6B7280',
    fontSize: 12,
    textAlign: 'right',
  },

  workItem: {
    borderWidth: 1, borderColor: '#E6EEFF', borderRadius: 10, backgroundColor: '#fff',
    marginBottom: 10, overflow: 'hidden'
  },
  workHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 12, backgroundColor: '#F8FAFF' },
  workDate: { fontFamily: 'Inter_500Medium', color: '#1f2c3a' },
  chevron: { width: 16, height: 16, tintColor: '#6B7280' },
  tokenRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 12 },
  token: { borderRadius: 8, paddingVertical: 8, paddingHorizontal: 10 },
  tokenTitle: { fontFamily: 'Inter_400Regular', color: '#6B7280', fontSize: 10 },
  tokenValue: { fontFamily: 'Inter_700Bold', color: '#1f2c3a', fontSize: 16 },

  modalContainer: { ...StyleSheet.absoluteFillObject, justifyContent: 'flex-end' },
  modalBackdrop: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.25)' },
  modalSheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#fff',
    borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingVertical: 10, paddingHorizontal: 16,
    shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 8, elevation: 8,
  },
  modalRow: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#E6EEFF' },
  modalText: { fontFamily: 'Inter_500Medium', color: '#1f2c3a' },
});
