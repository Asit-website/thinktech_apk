import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import { SafeAreaView, View, Text, StyleSheet, TouchableOpacity, Image, ScrollView, Modal, Pressable, Platform, TextInput, Alert, ActivityIndicator, KeyboardAvoidingView } from 'react-native';
import BottomNav from '../components/BottomNav';
import DateTimePicker from '@react-native-community/datetimepicker';
import { createLeaveRequest, getMyLeaveCategories, checkLeaveRange, uploadLeaveAttachment } from '../config/api';
import { notifyError, notifyInfo, notifySuccess } from '../utils/notify';

function formatDate(d) {
  if (!d) return 'DD / MM / YYYY';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd} / ${mm} / ${yyyy}`;
}

function toIsoDate(d) {
  if (!d) return null;
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export default function ApplyLeaveScreen({ navigation }) {
  const [leaveType, setLeaveType] = useState('');
  const [categories, setCategories] = useState([]);
  const [categoryKey, setCategoryKey] = useState('');
  const [startDate, setStartDate] = useState(null);
  const [endDate, setEndDate] = useState(null);
  const [showType, setShowType] = useState(false);
  const [showStart, setShowStart] = useState(false);
  const [showEnd, setShowEnd] = useState(false);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [attachment, setAttachment] = useState(null);
  const [showAttachmentModal, setShowAttachmentModal] = useState(false);
  const webFileInputRef = useRef(null);
  const webCameraInputRef = useRef(null);

  const onPickImageFromCamera = useCallback(async () => {
    if (Platform.OS === 'web') {
      try {
        if (webCameraInputRef.current) {
          webCameraInputRef.current.value = null;
          webCameraInputRef.current.click();
        }
      } catch (e) {
        Alert.alert('Error', 'Unable to open camera');
      }
      return;
    }
    try {
      const ImagePicker = await import('expo-image-picker');
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission required', 'Camera permission is needed to take a photo.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({ allowsEditing: false, quality: 0.8 });
      if (!result.canceled && result.assets?.length) {
        const asset = result.assets[0];
        setAttachment({ uri: asset.uri, name: asset.fileName || 'leave_camera.jpg', type: asset.mimeType || 'image/jpeg' });
      }
    } catch (e) {
      Alert.alert('Error', 'Unable to open camera');
    }
  }, []);

  const onPickImageFromLibrary = useCallback(async () => {
    if (Platform.OS === 'web') {
      try {
        if (webFileInputRef.current) {
          webFileInputRef.current.value = null;
          webFileInputRef.current.click();
        }
      } catch (e) {}
      return;
    }
    try {
      const ImagePicker = await import('expo-image-picker');
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission required', 'Media library permission is needed.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({ allowsEditing: false, quality: 0.8 });
      if (!result.canceled && result.assets?.length) {
        const asset = result.assets[0];
        setAttachment({ uri: asset.uri, name: asset.fileName || 'leave_gallery.jpg', type: asset.mimeType || 'image/jpeg' });
      }
    } catch (e) {
      Alert.alert('Error', 'Unable to open gallery');
    }
  }, []);

  const onPickDocument = useCallback(async () => {
    if (Platform.OS === 'web') {
      try {
        if (webFileInputRef.current) {
          webFileInputRef.current.value = null;
          webFileInputRef.current.click();
        }
      } catch (e) {}
      return;
    }
    try {
      const DocumentPicker = await import('expo-document-picker');
      const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false });
      if (res.type === 'success' || (res.assets && res.assets.length > 0)) {
        const doc = res.assets ? res.assets[0] : res;
        setAttachment({ uri: doc.uri, name: doc.name || 'document.pdf', type: doc.mimeType || 'application/octet-stream' });
      }
    } catch (e) {
      Alert.alert('Error', 'Unable to open file picker');
    }
  }, []);

  const onUploadAttachment = useCallback(() => {
    setShowAttachmentModal(true);
  }, []);

  const onWebFileChange = (e) => {
    const f = e?.target?.files?.[0];
    if (f) {
      const objectUrl = URL.createObjectURL(f);
      setAttachment({ uri: objectUrl, name: f.name || 'attachment.jpg', type: f.type || 'image/jpeg', file: f });
    }
  };

  // For web fallback we precompute a short list of dates
  const days = useMemo(() => {
    const arr = [];
    const base = new Date();
    for (let i = 0; i < 60; i++) {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
      arr.push(d);
    }
    return arr;
  }, []);

  useEffect(() => {
    let running = true;
    const dateIso = startDate ? toIsoDate(startDate) : undefined;
    (async () => {
      try {
        const res = await getMyLeaveCategories(dateIso);
        if (running && res?.success) {
          const raw = Array.isArray(res.categories) ? res.categories : [];
          // Explicitly filter out any "unpaid" categories from the mobile UI
          const filtered = raw.filter(c => 
            c.key?.toLowerCase() !== 'unpaid' && 
            !c.name?.toLowerCase().includes('unpaid')
          );
          setCategories(filtered);
        }
      } catch (e) {}
    })();
    return () => { running = false; };
  }, [startDate]);

  const selectedCategoryObj = useMemo(
    () => categories.find(c => c.key === categoryKey) || null,
    [categories, categoryKey]
  );

  const requestedDays = useMemo(() => {
    if (!startDate || !endDate) return 0;
    const s = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
    const e = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
    if (e < s) return 0;
    return Math.round((e - s) / (1000 * 60 * 60 * 24)) + 1;
  }, [startDate, endDate]);

  const categoryLabel = (c) => `${c.name} (${Math.max(0, Number(c.remaining || 0))} left)`;

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={[styles.backBtn, { flexDirection: 'row', alignItems: 'center' }]}>
          <Image source={require('../assets/arrow.png')} style={{ width: 18, height: 12, marginRight: 8 }} />
          <Text style={styles.headerTitle}>Apply Leave</Text>
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.field}>
            <Text style={styles.label}>Leave Category</Text>
            <TouchableOpacity onPress={() => setShowType(true)} activeOpacity={0.8} style={styles.inputRow}>
              <Text style={[styles.placeholder, categoryKey ? styles.valueText : null]}>
                {categoryKey ? categoryLabel(categories.find(c => c.key === categoryKey) || { name: categoryKey, remaining: 0 }) : 'Select category'}
              </Text>
              <Image source={require('../assets/down.png')} style={{ width: 12, height: 12 }} />
            </TouchableOpacity>
          </View>

          <View style={styles.row}>
            <View style={[styles.field, styles.colLeft]}>
              <Text style={styles.label}>Start Date</Text>
              <TouchableOpacity
                onPress={() => setShowStart(true)}
                activeOpacity={0.8}
                style={styles.inputRow}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Image source={require('../assets/calendar2-range.png')} style={{ width: 14, height: 14 }} />
                  <Text style={[styles.placeholder, { marginLeft: 8 }, startDate && styles.valueText]}>{formatDate(startDate)}</Text>
                </View>
              </TouchableOpacity>
            </View>

            <View style={[styles.field, styles.colRight]}>
              <Text style={styles.label}>End Date</Text>
              <TouchableOpacity
                onPress={() => setShowEnd(true)}
                activeOpacity={0.8}
                style={styles.inputRow}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Image source={require('../assets/calendar2-range.png')} style={{ width: 14, height: 14 }} />
                  <Text style={[styles.placeholder, { marginLeft: 8 }, endDate && styles.valueText]}>{formatDate(endDate)}</Text>
                </View>
              </TouchableOpacity>
            </View>
          </View>

          {selectedCategoryObj && (startDate || endDate) && (
            <View style={{
              backgroundColor: (selectedCategoryObj.hasMonthlyLimit && endDate && requestedDays > Number(selectedCategoryObj.availableThisMonth || 0))
                ? '#FEF2F2'
                : '#EFF6FF',
              borderWidth: 1,
              borderColor: (selectedCategoryObj.hasMonthlyLimit && endDate && requestedDays > Number(selectedCategoryObj.availableThisMonth || 0))
                ? '#FCA5A5'
                : '#BFDBFE',
              borderRadius: 10,
              padding: 12,
              marginBottom: 8,
            }}>
              {requestedDays > 0 && (
                <Text style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: '#1E293B', marginBottom: selectedCategoryObj.hasMonthlyLimit ? 4 : 0 }}>
                  Selected Duration: {requestedDays} {requestedDays === 1 ? 'day' : 'days'}
                </Text>
              )}
              {selectedCategoryObj.hasMonthlyLimit ? (
                <>
                  <Text style={{
                    fontSize: 13,
                    fontFamily: 'Inter_600SemiBold',
                    color: (endDate && requestedDays > Number(selectedCategoryObj.availableThisMonth || 0)) ? '#DC2626' : '#0369A1',
                  }}>
                    Available in {selectedCategoryObj.monthName || 'This Month'}: {Math.max(0, Number(selectedCategoryObj.availableThisMonth ?? 0))} day(s) left
                  </Text>
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: '#475569', marginTop: 3 }}>
                    Annual Balance: {Math.max(0, Number(selectedCategoryObj.remaining || 0))} left • Limit: {selectedCategoryObj.maxLeavePerMonth}/mo{selectedCategoryObj.accumulation ? ' (Accumulation ON)' : ''}
                  </Text>
                  {endDate && requestedDays > Number(selectedCategoryObj.availableThisMonth ?? 0) && (
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_500Medium', color: '#DC2626', marginTop: 4 }}>
                      ⚠️ Requested days exceed this month&apos;s available limit.
                    </Text>
                  )}
                </>
              ) : (
                <Text style={{ fontSize: 12, fontFamily: 'Inter_500Medium', color: '#0369A1' }}>
                  Annual Balance: {Math.max(0, Number(selectedCategoryObj.remaining || 0))} day(s) left (No monthly cap)
                </Text>
              )}
            </View>
          )}

          <View style={{ height: 16 }} />

          <View style={styles.field}>
            <Text style={styles.label}>Reason</Text>
            <View style={styles.textAreaWrap}>
              <TextInput
                value={reason}
                onChangeText={setReason}
                placeholder="Optional"
                placeholderTextColor="#9CA3AF"
                style={styles.textArea}
                multiline
              />
            </View>
          </View>

          <View style={{ height: 16 }} />

          <View style={styles.field}>
            <Text style={styles.label}>Attachment (Optional)</Text>
            <View style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderWidth: 1,
              borderColor: '#E5E7EB',
              borderRadius: 8,
              paddingHorizontal: 12,
              paddingVertical: 10,
              backgroundColor: '#F9FAFB'
            }}>
              <View style={{ flex: 1, marginRight: 8 }}>
                {attachment ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text style={{ fontSize: 13, color: '#125EC9', fontFamily: 'Inter_500Medium', flex: 1 }} numberOfLines={1}>
                      📎 {attachment.name || 'Selected File'}
                    </Text>
                  </View>
                ) : (
                  <Text style={{ fontSize: 12, color: '#9CA3AF', fontFamily: 'Inter_400Regular' }}>
                    Upload medical slip, ticket, or document
                  </Text>
                )}
              </View>

              <View style={{ flexDirection: 'row', gap: 6 }}>
                {!attachment ? (
                  <>
                    <TouchableOpacity
                      onPress={onPickImageFromCamera}
                      activeOpacity={0.8}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 4,
                        backgroundColor: '#059669',
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderRadius: 6
                      }}
                    >
                      <Text style={{ color: '#fff', fontSize: 11, fontFamily: 'Inter_600SemiBold' }}>
                        📷 Camera
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={onUploadAttachment}
                      activeOpacity={0.8}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 4,
                        backgroundColor: '#125EC9',
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderRadius: 6
                      }}
                    >
                      <Text style={{ color: '#fff', fontSize: 11, fontFamily: 'Inter_600SemiBold' }}>
                        📁 Upload
                      </Text>
                    </TouchableOpacity>
                  </>
                ) : (
                  <>
                    <TouchableOpacity
                      onPress={() => setShowAttachmentModal(true)}
                      activeOpacity={0.8}
                      style={{
                        backgroundColor: '#125EC9',
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderRadius: 6
                      }}
                    >
                      <Text style={{ color: '#fff', fontSize: 11, fontFamily: 'Inter_600SemiBold' }}>
                        Change
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => setAttachment(null)}
                      activeOpacity={0.8}
                      style={{
                        backgroundColor: '#EF4444',
                        paddingHorizontal: 8,
                        paddingVertical: 6,
                        borderRadius: 6
                      }}
                    >
                      <Text style={{ color: '#fff', fontSize: 11, fontFamily: 'Inter_600SemiBold' }}>✕</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            </View>

            {Platform.OS === 'web' && (
              <>
                <input
                  ref={webFileInputRef}
                  type="file"
                  style={{ display: 'none' }}
                  onChange={onWebFileChange}
                />
                <input
                  ref={webCameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  style={{ display: 'none' }}
                  onChange={onWebFileChange}
                />
              </>
            )}
          </View>
        </ScrollView>

        <TouchableOpacity
          style={styles.applyBtn}
          activeOpacity={0.9}
          disabled={loading}
          onPress={async () => {
            if (!categoryKey || !startDate || !endDate) {
              notifyInfo('Please select category and dates.');
              return;
            }

            // Calculate requested days
            const start = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
            const end = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
            const diffTime = Math.abs(end - start);
            const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;

            // Check balance
            const selectedCat = categories.find(c => c.key === categoryKey);
            if (selectedCat && diffDays > Number(selectedCat.remaining || 0)) {
              notifyError('you dont have enough leave balance');
              return;
            }

            setLoading(true);
            try {
              // Check for weekly off or holidays in range
              const checkRes = await checkLeaveRange(toIsoDate(startDate), toIsoDate(endDate));
              if (checkRes?.success && checkRes.conflict) {
                setLoading(false);
                notifyError(checkRes.message);
                return;
              }

              let attachmentUrl = null;
              if (attachment) {
                try {
                  const upRes = await uploadLeaveAttachment(attachment);
                  if (upRes?.success && upRes.url) {
                    attachmentUrl = upRes.url;
                  }
                } catch (upErr) {
                  console.error('Failed to upload attachment:', upErr);
                }
              }

              const res = await createLeaveRequest({
                leaveType: 'PAID',
                startDate: toIsoDate(startDate),
                endDate: toIsoDate(endDate),
                reason: reason?.trim() ? reason.trim() : undefined,
                categoryKey,
                attachment: attachmentUrl
              });
              if (res?.success) {
                notifySuccess('Leave request submitted successfully.');
                navigation.goBack();
              } else {
                notifyError(res?.message || 'Unable to submit leave request. Please try again.');
              }
            } catch (e) {
              const errMsg = e?.response?.data?.message || 'Unable to submit leave request. Please try again.';
              notifyError(errMsg);
            } finally {
              setLoading(false);
            }
          }}
        >
          {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.applyText}>Apply</Text>}
        </TouchableOpacity>
      </KeyboardAvoidingView>

      {/* Attachment Source Selection Modal */}
      <Modal visible={showAttachmentModal} transparent animationType="fade" onRequestClose={() => setShowAttachmentModal(false)}>
        <View style={styles.modalContainerCenter}>
          <Pressable style={styles.modalBackdropFill} onPress={() => setShowAttachmentModal(false)} />
          <View style={[styles.modalDialog, { maxWidth: 330, padding: 20 }]}>
            <Text style={[styles.modalTitle, { textAlign: 'center', fontSize: 16, marginBottom: 16 }]}>
              Attach Document / Photo
            </Text>

            <TouchableOpacity
              style={styles.attachmentOptionBtn}
              onPress={() => {
                setShowAttachmentModal(false);
                setTimeout(onPickImageFromCamera, 150);
              }}
            >
              <Text style={styles.attachmentOptionIcon}>📷</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.attachmentOptionTitle}>Take Photo</Text>
                <Text style={styles.attachmentOptionSub}>Use camera to capture document</Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.attachmentOptionBtn}
              onPress={() => {
                setShowAttachmentModal(false);
                setTimeout(onPickImageFromLibrary, 150);
              }}
            >
              <Text style={styles.attachmentOptionIcon}>🖼️</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.attachmentOptionTitle}>Photo Library</Text>
                <Text style={styles.attachmentOptionSub}>Choose image from gallery</Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.attachmentOptionBtn}
              onPress={() => {
                setShowAttachmentModal(false);
                setTimeout(onPickDocument, 150);
              }}
            >
              <Text style={styles.attachmentOptionIcon}>📄</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.attachmentOptionTitle}>Browse Document</Text>
                <Text style={styles.attachmentOptionSub}>PDF, DOC, or file</Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.attachmentCancelBtn}
              onPress={() => setShowAttachmentModal(false)}
            >
              <Text style={styles.attachmentCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Type Picker Modal */}
      <Modal visible={showType} transparent animationType="fade" onRequestClose={() => setShowType(false)}>
        <View style={styles.modalContainerCenter}>
          <Pressable style={styles.modalBackdropFill} onPress={() => setShowType(false)} />
          <View style={styles.modalDialog}>
            <Text style={[styles.modalTitle, { textAlign: 'center', fontSize: 16, marginBottom: 12 }]}>Select Category</Text>
            {categories.map((c) => (
              <TouchableOpacity key={c.key} style={styles.modalRow} onPress={() => { setCategoryKey(c.key); setShowType(false); }}>
                <Text style={styles.modalText}>{categoryLabel(c)}</Text>
                {c.hasMonthlyLimit && (
                  <Text style={{ fontSize: 11, color: '#0369A1', marginTop: 2, fontFamily: 'Inter_500Medium' }}>
                    Avail in {c.monthName || 'this month'}: {Math.max(0, Number(c.availableThisMonth ?? 0))} day(s) (Limit: {c.maxLeavePerMonth}/mo)
                  </Text>
                )}
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </Modal>

      {/* Web fallback modal for Start Date */}
      {Platform.OS === 'web' && showStart && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setShowStart(false)}>
          <View style={styles.modalContainerCenter}>
            <Pressable style={styles.modalBackdropFill} onPress={() => setShowStart(false)} />
            <View style={styles.modalSheetLarge}>
              <Text style={styles.modalTitle}>Select start date</Text>
              <ScrollView style={{ maxHeight: 260 }}>
                {days.map((d) => (
                  <TouchableOpacity key={`s-${d.toDateString()}`} style={styles.modalRow} onPress={() => { setStartDate(d); setShowStart(false); if (endDate && endDate < d) setEndDate(d); }}>
                    <Text style={styles.modalText}>{formatDate(d)}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}

      {/* Native Start Date Picker */}
      {Platform.OS !== 'web' && showStart && (
        <DateTimePicker
          value={startDate || new Date()}
          mode="date"
          display="default"
          minimumDate={new Date()}
          onChange={(event, selectedDate) => {
            setShowStart(false);
            if (selectedDate) {
              setStartDate(selectedDate);
              if (endDate && endDate < selectedDate) {
                setEndDate(selectedDate);
              }
            }
          }}
        />
      )}

      {/* Web fallback modal for End Date */}
      {Platform.OS === 'web' && showEnd && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setShowEnd(false)}>
          <View style={styles.modalContainerCenter}>
            <Pressable style={styles.modalBackdropFill} onPress={() => setShowEnd(false)} />
            <View style={styles.modalSheetLarge}>
              <Text style={styles.modalTitle}>Select end date</Text>
              <ScrollView style={{ maxHeight: 260 }}>
                {days
                  .filter((d) => !startDate || d >= new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate()))
                  .map((d) => (
                    <TouchableOpacity key={`e-${d.toDateString()}`} style={styles.modalRow} onPress={() => { setEndDate(d); setShowEnd(false); }}>
                      <Text style={styles.modalText}>{formatDate(d)}</Text>
                    </TouchableOpacity>
                  ))}
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}

      {/* Native End Date Picker */}
      {Platform.OS !== 'web' && showEnd && (
        <DateTimePicker
          value={endDate || startDate || new Date()}
          mode="date"
          display="default"
          minimumDate={startDate || new Date()}
          onChange={(event, selectedDate) => {
            setShowEnd(false);
            if (selectedDate) setEndDate(selectedDate);
          }}
        />
      )}
      {/* <BottomNav navigation={navigation} activeKey="salary" /> */}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#ffffff' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'start',
    paddingHorizontal: 16, paddingTop: 30, paddingBottom: 30,
    marginLeft: 5, marginRight: 5,
    borderBottomWidth: 1, borderBottomColor: '#B3B3B3',
    backgroundColor: '#ffffff',
    shadowColor: '#000',
    // shadowOffset intentionally omitted to match other screens
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 6,
  },
  backBtn: { paddingTop:6,paddingBottom:6 },
  backChevron: { fontSize: 18, color: '#125EC9', fontFamily: 'Inter_600SemiBold' },
  headerTitle: { fontSize: 18, color: '#454545', fontFamily: 'Inter_600SemiBold' },

  content: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 40 },

  row: { flexDirection: 'row', gap: 12 },
  colLeft: { flex: 1 },
  colRight: { flex: 1 },
  field: { marginBottom: 18 },
  label: { color: '#6B7280', fontFamily: 'Inter_400Regular', fontSize: 12, marginBottom: 6 },
  inputRow: {
    height: 40,
    borderRadius: 8,
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 12,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  placeholder: { color: '#616161', fontFamily: 'Inter_400Regular', fontSize: 12 },

  applyBtn: {
    marginHorizontal: 16, marginBottom: 30,
    height: 44, borderRadius: 8,
    backgroundColor: '#125EC9', alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 6, elevation: 6,
  },
  applyText: { color: '#fff', fontFamily: 'Inter_600SemiBold', fontSize: 16 },

  textAreaWrap: {
    borderRadius: 8,
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  textArea: {
    minHeight: 80,
    color: '#1f2c3a',
    fontFamily: 'Inter_400Regular',
    fontSize: 12,
    textAlignVertical: 'top',
    outline: 'none',
  },

  // Modal styles for select and date pickers
  modalContainer: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
  },
  modalContainerCenter: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalBackdropFill: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  modalBackdrop: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  modalSheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingVertical: 8,
    paddingHorizontal: 16,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 8,
  },
  modalSheetLarge: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 24,
    backgroundColor: '#ffffff',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 8,
  },
  modalTitle: { color: '#125EC9', fontFamily: 'Inter_600SemiBold', marginBottom: 8 },
  modalRow: {
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E6EEFF',
  },
  modalText: { color: '#1f2c3a', fontFamily: 'Inter_500Medium' },
  modalDialog: {
    width: '85%',
    backgroundColor: '#ffffff',
    borderRadius: 16,
    paddingVertical: 20,
    paddingHorizontal: 20,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 10,
  },
  valueText: { color: '#1f2c3a', fontFamily: 'Inter_500Medium' },
  attachmentOptionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: '#F8FAFF',
    borderWidth: 1,
    borderColor: '#E6EEFF',
    marginBottom: 10,
  },
  attachmentOptionIcon: {
    fontSize: 22,
    marginRight: 12,
  },
  attachmentOptionTitle: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 14,
    color: '#1f2c3a',
  },
  attachmentOptionSub: {
    fontFamily: 'Inter_400Regular',
    fontSize: 11,
    color: '#6B7280',
    marginTop: 2,
  },
  attachmentCancelBtn: {
    marginTop: 6,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 8,
    backgroundColor: '#F3F4F6',
  },
  attachmentCancelText: {
    fontFamily: 'Inter_500Medium',
    color: '#4B5563',
    fontSize: 13,
  },
});
