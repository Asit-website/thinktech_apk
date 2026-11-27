import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Linking,
  Text,
  TouchableOpacity,
  ScrollView,
  Image,
  RefreshControl,
  Modal,
  TextInput,
  ActivityIndicator,
  Platform,
  KeyboardAvoidingView,
  StyleSheet,
  Alert
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import DateTimePicker from '@react-native-community/datetimepicker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL, listMyAssignedJobs, listMyClients, createSelfAssignedJob, updateSelfAssignedJob, getPlacesAutocomplete, getPlaceDetails } from '../config/api';
import { notifySuccess, notifyError } from '../utils/notify';

const GOOGLE_MAPS_API_KEY = 'AIzaSyBukqAGI9NioKWUOgzVs0vXrBOg9DnbwLo';

export default function AssignedJobsScreen() {
  const navigation = useNavigation();
  const route = useRoute();
  const modalScrollRef = useRef(null);
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [clients, setClients] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);

  // Modal & Form States
  const [modalVisible, setModalVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [editingJobId, setEditingJobId] = useState(null);
  const [clientPickerVisible, setClientPickerVisible] = useState(false);
  const [clientSearch, setClientSearch] = useState('');

  // Form fields matching Admin exactly
  const [selectedClient, setSelectedClient] = useState(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState('pending');
  const [assignedOn, setAssignedOn] = useState(null);
  const [dueDate, setDueDate] = useState(null);
  const [clientAddress, setClientAddress] = useState('');
  const [addressSuggestions, setAddressSuggestions] = useState([]);
  const [searchingAddress, setSearchingAddress] = useState(false);
  const [selectedCoords, setSelectedCoords] = useState({ lat: null, lng: null });

  // Picker States
  const [showAssignedOnPicker, setShowAssignedOnPicker] = useState(false);
  const [showDueDatePicker, setShowDueDatePicker] = useState(false);

  const loadUserData = async () => {
    try {
      const userStr = await AsyncStorage.getItem('user');
      if (userStr) {
        setCurrentUser(JSON.parse(userStr));
      }
    } catch (_) {}
  };

  const loadClients = async () => {
    try {
      const res = await listMyClients();
      const list = Array.isArray(res?.clients) ? res.clients : (Array.isArray(res) ? res : []);
      setClients(list.filter(c => c.active !== false));
    } catch (_) {
      setClients([]);
    }
  };

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await listMyAssignedJobs();
      const rows = Array.isArray(res?.jobs) ? res.jobs : [];
      const filtered = rows.filter((r) => {
        const c = r?.client;
        if (!c) return true;
        let ex = c.extra || {};
        if (typeof ex === 'string') {
          try { ex = JSON.parse(ex); } catch (_) { ex = {}; }
        }
        return ex.active !== false;
      });
      const mapped = filtered.map((r) => ({
        id: String(r.id),
        clientId: r.client?.id || r.clientId,
        client: r.client?.name || 'Client',
        title: r.title || 'Assigned Job',
        description: r.description || '',
        address: r.clientAddress || r.client?.location || '',
        clientLat: r.clientLat,
        clientLng: r.clientLng,
        tag: String(r.status || 'pending').toUpperCase(),
        assignedOn: r.assignedOn,
        dueDate: r.dueDate,
        isSelfAssigned: !!r.isSelfAssigned,
      }));

      setJobs(mapped);
    } catch (_) {}
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    loadUserData();
    loadClients();
    load();
  }, [load]);

  const handlePrintAssignedJobsPdf = async () => {
    try {
      const token = await AsyncStorage.getItem('auth_token');
      const baseURL = API_BASE_URL || 'http://localhost:4000';
      const params = [];
      if (token) params.push(`token=${encodeURIComponent(token)}`);

      const queryString = params.length > 0 ? `?${params.join('&')}` : '';
      const url = `${baseURL}/sales/assigned-jobs/report/pdf${queryString}`;

      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.open(url, '_blank');
      } else {
        await Linking.openURL(url);
      }
    } catch (e) {
      console.error('Error opening assigned jobs PDF:', e);
      notifyError('Failed to open assigned jobs PDF');
    }
  };

  const openAssignModal = () => {
    setEditingJobId(null);
    setSelectedClient(null);
    setTitle('');
    setDescription('');
    setStatus('pending');
    setAssignedOn(null);
    setDueDate(null);
    setClientAddress('');
    setAddressSuggestions([]);
    setSelectedCoords({ lat: null, lng: null });
    setModalVisible(true);
  };

  const openEditModal = (job) => {
    if (!job?.isSelfAssigned) {
      notifyInfo('Admin-assigned jobs cannot be edited. You can only edit self-assigned jobs.');
      return;
    }
    setEditingJobId(job.id);
    const foundClient = clients.find(c => String(c.id) === String(job.clientId) || c.name === job.client);
    setSelectedClient(foundClient || { id: job.clientId, name: job.client });
    setTitle(job.title || '');
    setDescription(job.description || '');
    setStatus(String(job.tag || 'pending').toLowerCase());
    setAssignedOn(job.assignedOn ? new Date(job.assignedOn) : null);
    setDueDate(job.dueDate ? new Date(job.dueDate) : null);
    setClientAddress(job.address || '');
    setAddressSuggestions([]);
    setSelectedCoords({ lat: job.clientLat || null, lng: job.clientLng || null });
    setModalVisible(true);
  };

  useEffect(() => {
    if (route?.params?.editJobId && jobs.length > 0) {
      const target = jobs.find(j => String(j.id) === String(route.params.editJobId));
      if (target && target.isSelfAssigned) {
        openEditModal(target);
      }
    }
  }, [route?.params?.editJobId, jobs]);

  const handleSelectClient = (c) => {
    setSelectedClient(c);
    setClientPickerVisible(false);
  };

  const handleAddressChange = async (text) => {
    setClientAddress(text);
    if (!text || text.trim().length < 2) {
      setAddressSuggestions([]);
      return;
    }
    try {
      setSearchingAddress(true);
      const data = await getPlacesAutocomplete(text.trim());
      if (data?.success && Array.isArray(data?.predictions)) {
        setAddressSuggestions(data.predictions);
        if (data.predictions.length > 0) {
          setTimeout(() => {
            modalScrollRef.current?.scrollToEnd({ animated: true });
          }, 100);
        }
      } else {
        setAddressSuggestions([]);
      }
    } catch (e) {
      setAddressSuggestions([]);
    } finally {
      setSearchingAddress(false);
    }
  };

  const handleSelectSuggestion = async (item) => {
    const formatted = item.description || item.structured_formatting?.main_text || '';
    setClientAddress(formatted);
    setAddressSuggestions([]);
    try {
      const data = await getPlaceDetails(item.place_id);
      const loc = data?.result?.geometry?.location;
      if (loc) {
        setSelectedCoords({ lat: loc.lat, lng: loc.lng });
      }
      if (data?.result?.formatted_address) {
        setClientAddress(data.result.formatted_address);
      }
    } catch (_) {}
  };

  const handleSubmit = async () => {
    if (!selectedClient) {
      notifyError('Please select a client');
      return;
    }
    if (!title.trim()) {
      notifyError('Please enter a title');
      return;
    }

    try {
      setSubmitting(true);
      const payload = {
        clientId: selectedClient.id,
        title: title.trim(),
        description: description.trim() || undefined,
        status: status || 'pending',
        assignedOn: assignedOn ? assignedOn.toISOString() : undefined,
        dueDate: dueDate ? dueDate.toISOString() : undefined,
        clientAddress: clientAddress.trim() || undefined,
        clientLat: selectedCoords.lat || selectedClient?.lat || selectedClient?.latitude || undefined,
        clientLng: selectedCoords.lng || selectedClient?.lng || selectedClient?.longitude || undefined,
      };

      let res;
      if (editingJobId) {
        res = await updateSelfAssignedJob(editingJobId, payload);
      } else {
        res = await createSelfAssignedJob(payload);
      }

      if (res?.success) {
        notifySuccess(editingJobId ? 'Job updated successfully' : 'Job assigned successfully');
        setModalVisible(false);
        setEditingJobId(null);
        load();
      } else {
        notifyError(res?.message || (editingJobId ? 'Failed to update job' : 'Failed to assign job'));
      }
    } catch (e) {
      notifyError(e?.response?.data?.message || e?.message || (editingJobId ? 'Failed to update job' : 'Failed to assign job'));
    } finally {
      setSubmitting(false);
    }
  };

  const filteredClients = clients.filter(c => 
    !clientSearch.trim() || (c.name || '').toLowerCase().includes(clientSearch.toLowerCase())
  );

  return (
    <View style={{ flex: 1, backgroundColor: '#F8FAFC' }}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Image source={require('../assets/arrow.png')} style={{ width: 18, height: 12, marginRight: 8, tintColor: '#125EC9' }} />
          <Text style={{ fontSize: 18, color: '#1E293B', fontFamily: 'Inter_600SemiBold', fontWeight: '700' }}>Assigned Jobs</Text>
        </TouchableOpacity>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <TouchableOpacity onPress={handlePrintAssignedJobsPdf} style={styles.pdfDownloadBtn}>
            <Text style={{ fontSize: 13, marginRight: 4 }}>📄</Text>
            <Text style={styles.pdfDownloadBtnText}>PDF</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={openAssignModal} style={styles.headerActionBtn}>
            <Text style={styles.headerActionText}>+ Assign Job</Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 160 }} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
        {jobs.length === 0 && !loading && (
          <View style={{ alignItems: 'center', marginTop: 80 }}>
            <Text style={{ color: '#94A3B8', fontSize: 15, fontWeight: '600' }}>No assigned jobs found</Text>
            <TouchableOpacity onPress={openAssignModal} style={{ marginTop: 14, backgroundColor: '#125EC9', paddingVertical: 10, paddingHorizontal: 20, borderRadius: 20 }}>
              <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>+ Assign Your First Job</Text>
            </TouchableOpacity>
          </View>
        )}

        {jobs.map((job) => (
          <TouchableOpacity key={job.id} activeOpacity={0.8} style={{ marginBottom: 12 }} onPress={() => navigation.navigate('AssignedJobDetail', { jobId: job.id })}>
            <View style={styles.jobCard}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, marginRight: 8 }}>
                  <Image source={require('../assets/assigned2.png')} style={{ width: 12, height: 16 }} />
                  <Text style={{ fontSize: 15, fontFamily: 'Inter_600SemiBold', color: '#1E293B', fontWeight: '700' }} numberOfLines={1}>{job.client}</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  {job.isSelfAssigned ? (
                    <View style={{ backgroundColor: '#F3E8FF', borderRadius: 4, paddingVertical: 2, paddingHorizontal: 6, borderWidth: 1, borderColor: '#E9D5FF' }}>
                      <Text style={{ fontSize: 9, color: '#7E22CE', fontWeight: '700' }}>Self</Text>
                    </View>
                  ) : (
                    <View style={{ backgroundColor: '#EFF6FF', borderRadius: 4, paddingVertical: 2, paddingHorizontal: 6, borderWidth: 1, borderColor: '#BFDBFE' }}>
                      <Text style={{ fontSize: 9, color: '#1E40AF', fontWeight: '700' }}>Admin</Text>
                    </View>
                  )}
                  {(() => {
                    const s = String(job.tag || '').toLowerCase();
                    const conf = s === 'complete'
                      ? { bg: '#DCFCE7', border: '#DCFCE7', color: '#166534' }
                      : s === 'inprogress'
                      ? { bg: '#E0ECFF', border: '#E0ECFF', color: '#1D4ED8' }
                      : { bg: '#FFF0C7', border: '#FFF0C7', color: '#987500' };
                    return (
                      <View style={{ backgroundColor: conf.bg, borderRadius: 6, paddingVertical: 3, paddingHorizontal: 8, borderWidth: 1, borderColor: conf.border }}>
                        <Text style={{ fontSize: 9, color: conf.color, fontWeight: '700' }}>{job.tag}</Text>
                      </View>
                    );
                  })()}
                </View>
              </View>

              {job.title ? (
                <Text style={{ fontSize: 13, color: '#334155', fontWeight: '600', marginTop: 6 }} numberOfLines={1}>
                  {job.title}
                </Text>
              ) : null}

              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
                <Text style={{ fontSize: 11, color: '#64748B' }} numberOfLines={2}>{job.address || 'No address specified'}</Text>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#F1F5F9' }}>
                <Text style={{ fontSize: 11, color: '#64748B' }}>
                  {job.dueDate ? `Due: ${new Date(job.dueDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}
                </Text>
                {job.isSelfAssigned ? (
                  <TouchableOpacity
                    onPress={(e) => {
                      if (e && e.stopPropagation) e.stopPropagation();
                      openEditModal(job);
                    }}
                    style={{
                      backgroundColor: '#FAF5FF',
                      borderWidth: 1,
                      borderColor: '#D8B4FE',
                      borderRadius: 6,
                      paddingVertical: 4,
                      paddingHorizontal: 12,
                    }}
                  >
                    <Text style={{ fontSize: 11, color: '#7E22CE', fontWeight: '700' }}>Edit Job</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Floating Action Button */}
      <TouchableOpacity onPress={openAssignModal} style={styles.fab}>
        <Text style={styles.fabText}>+</Text>
      </TouchableOpacity>

      {/* Assign Job Modal matching Admin Form fields */}
      <Modal visible={modalVisible} transparent animationType="slide">
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{editingJobId ? 'Edit Assigned Job' : 'Assign Job'}</Text>
              <TouchableOpacity onPress={() => { setModalVisible(false); setEditingJobId(null); }} style={styles.modalCloseBtn}>
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView ref={modalScrollRef} showsVerticalScrollIndicator={false} contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
              {/* Client Field */}
              <Text style={styles.label}>* Client</Text>
              <TouchableOpacity onPress={() => { setClientSearch(''); setClientPickerVisible(true); }} style={styles.pickerBtn}>
                <Text style={[styles.pickerBtnText, !selectedClient && { color: '#9CA3AF' }]} numberOfLines={1}>
                  {selectedClient ? selectedClient.name : 'Select client'}
                </Text>
                <Text style={{ color: '#125EC9', fontSize: 13, fontWeight: '700' }}>▼</Text>
              </TouchableOpacity>

              {/* Staff Field (Pre-filled and locked) */}
              <Text style={styles.label}>* Staff</Text>
              <View style={[styles.input, { backgroundColor: '#F1F5F9', justifyContent: 'center' }]}>
                <Text style={{ color: '#334155', fontWeight: '700', fontSize: 13 }}>
                  {currentUser?.name || currentUser?.profile?.name || 'Current User'}
                </Text>
              </View>

              {/* Title Field */}
              <Text style={styles.label}>* Title</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g., First Visit"
                placeholderTextColor="#9CA3AF"
                value={title}
                onChangeText={setTitle}
              />

              {/* Description Field */}
              <Text style={styles.label}>Description</Text>
              <TextInput
                style={[styles.input, { height: 70, textAlignVertical: 'top' }]}
                placeholder="Optional"
                placeholderTextColor="#9CA3AF"
                multiline
                numberOfLines={3}
                value={description}
                onChangeText={setDescription}
              />

              {/* Status Field */}
              <Text style={styles.label}>Status</Text>
              <View style={styles.statusRow}>
                {['pending', 'inprogress', 'complete'].map((s) => (
                  <TouchableOpacity
                    key={s}
                    onPress={() => setStatus(s)}
                    style={[styles.statusOption, status === s && styles.statusOptionActive]}
                  >
                    <Text style={[styles.statusOptionText, status === s && styles.statusOptionTextActive]}>
                      {s}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Assigned On Field */}
              <Text style={styles.label}>Assigned On</Text>
              <TouchableOpacity onPress={() => setShowAssignedOnPicker(true)} style={styles.pickerBtn}>
                <Text style={[styles.pickerBtnText, !assignedOn && { color: '#9CA3AF' }]}>
                  {assignedOn ? `${assignedOn.toLocaleDateString()} ${assignedOn.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Select date'}
                </Text>
                <Text style={{ color: '#64748B', fontSize: 13 }}>📅</Text>
              </TouchableOpacity>
              {showAssignedOnPicker && (
                <DateTimePicker
                  value={assignedOn || new Date()}
                  mode="date"
                  display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                  onChange={(_, d) => {
                    setShowAssignedOnPicker(false);
                    if (d) setAssignedOn(d);
                  }}
                />
              )}

              {/* Due Date Field */}
              <Text style={styles.label}>Due Date</Text>
              <TouchableOpacity onPress={() => setShowDueDatePicker(true)} style={styles.pickerBtn}>
                <Text style={[styles.pickerBtnText, !dueDate && { color: '#9CA3AF' }]}>
                  {dueDate ? `${dueDate.toLocaleDateString()} ${dueDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Select date'}
                </Text>
                <Text style={{ color: '#64748B', fontSize: 13 }}>📅</Text>
              </TouchableOpacity>
              {showDueDatePicker && (
                <DateTimePicker
                  value={dueDate || new Date()}
                  mode="date"
                  display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                  onChange={(_, d) => {
                    setShowDueDatePicker(false);
                    if (d) setDueDate(d);
                  }}
                />
              )}

              {/* Client Address Field with Google Places Autocomplete */}
              <Text style={styles.label}>Client Address</Text>
              <TextInput
                style={styles.input}
                placeholder="Search client address..."
                placeholderTextColor="#9CA3AF"
                value={clientAddress}
                onChangeText={handleAddressChange}
              />
              {searchingAddress && (
                <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4, gap: 6 }}>
                  <ActivityIndicator size="small" color="#125EC9" />
                  <Text style={{ fontSize: 11, color: '#64748B' }}>Searching locations...</Text>
                </View>
              )}
              {addressSuggestions.length > 0 && (
                <View style={styles.suggestionsContainer}>
                  {addressSuggestions.map((sug) => (
                    <TouchableOpacity
                      key={sug.place_id}
                      style={styles.suggestionItem}
                      onPress={() => handleSelectSuggestion(sug)}
                    >
                      <Text style={{ fontSize: 14, marginRight: 8 }}>📍</Text>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.suggestionMainText} numberOfLines={1}>
                          {sug.structured_formatting?.main_text || sug.description}
                        </Text>
                        {sug.structured_formatting?.secondary_text ? (
                          <Text style={styles.suggestionSecondaryText} numberOfLines={1}>
                            {sug.structured_formatting.secondary_text}
                          </Text>
                        ) : null}
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </ScrollView>

            {/* Modal Actions */}
            <View style={styles.modalFooter}>
              <TouchableOpacity onPress={() => { setModalVisible(false); setEditingJobId(null); }} style={styles.cancelBtn}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleSubmit} disabled={submitting} style={styles.submitBtn}>
                {submitting ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.submitBtnText}>{editingJobId ? 'Save Changes' : 'Assign'}</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Client Selector Modal */}
      <Modal visible={clientPickerVisible} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContainer, { maxHeight: '75%' }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Client</Text>
              <TouchableOpacity onPress={() => setClientPickerVisible(false)} style={styles.modalCloseBtn}>
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6 }}>
              <TextInput
                style={[styles.input, { height: 42 }]}
                placeholder="Search client by name..."
                placeholderTextColor="#9CA3AF"
                value={clientSearch}
                onChangeText={setClientSearch}
                autoFocus
              />
            </View>

            <ScrollView contentContainerStyle={{ padding: 16 }}>
              {filteredClients.length === 0 ? (
                <Text style={{ textAlign: 'center', color: '#94A3B8', marginTop: 20 }}>No clients found</Text>
              ) : (
                filteredClients.map((c) => (
                  <TouchableOpacity
                    key={c.id}
                    onPress={() => handleSelectClient(c)}
                    style={styles.clientItem}
                  >
                    <Text style={styles.clientItemName}>{c.name}</Text>
                    {c.location ? (
                      <Text style={styles.clientItemAddress} numberOfLines={1}>📍 {c.location}</Text>
                    ) : null}
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 36,
    paddingBottom: 16,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
  },
  headerActionBtn: {
    backgroundColor: '#EEF2FF',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#C7D2FE',
  },
  headerActionText: {
    color: '#125EC9',
    fontWeight: '700',
    fontSize: 12,
  },
  pdfDownloadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0F3B8C',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 16,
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
  jobCard: {
    backgroundColor: '#ffffff',
    borderRadius: 10,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    elevation: 2,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
  },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 30,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#125EC9',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 6,
    shadowColor: '#125EC9',
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  fabText: {
    color: '#ffffff',
    fontSize: 28,
    lineHeight: 30,
    fontWeight: '600',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalContainer: {
    width: '100%',
    maxHeight: '90%',
    backgroundColor: '#ffffff',
    borderRadius: 16,
    overflow: 'hidden',
    elevation: 10,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
  },
  modalCloseBtn: {
    padding: 6,
  },
  modalCloseText: {
    fontSize: 18,
    color: '#64748B',
    fontWeight: '700',
  },
  modalBody: {
    padding: 18,
    paddingBottom: 60,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 6,
    marginTop: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  input: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: '#0F172A',
    backgroundColor: '#FFFFFF',
  },
  pickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
  },
  pickerBtnText: {
    fontSize: 13,
    color: '#0F172A',
    fontWeight: '500',
  },
  statusRow: {
    flexDirection: 'row',
    gap: 8,
  },
  statusOption: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  statusOptionActive: {
    backgroundColor: '#125EC9',
    borderColor: '#125EC9',
  },
  statusOptionText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
    textTransform: 'capitalize',
  },
  statusOptionTextActive: {
    color: '#FFFFFF',
  },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    padding: 14,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    backgroundColor: '#F8FAFC',
  },
  cancelBtn: {
    paddingVertical: 9,
    paddingHorizontal: 18,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  cancelBtnText: {
    color: '#475569',
    fontWeight: '700',
    fontSize: 13,
  },
  submitBtn: {
    paddingVertical: 9,
    paddingHorizontal: 22,
    borderRadius: 8,
    backgroundColor: '#125EC9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  suggestionsContainer: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    marginTop: 4,
    maxHeight: 180,
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  suggestionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  suggestionMainText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E293B',
  },
  suggestionSecondaryText: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  clientItem: {
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 8,
  },
  clientItemName: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1E293B',
  },
  clientItemAddress: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
});
