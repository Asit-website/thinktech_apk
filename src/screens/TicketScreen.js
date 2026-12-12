import React, { useState, useEffect } from 'react';
import {
    SafeAreaView,
    View,
    Text,
    TouchableOpacity,
    StyleSheet,
    Image,
    FlatList,
    Modal,
    TextInput,
    ActivityIndicator,
    ScrollView,
    RefreshControl,
    Alert,
    Platform,
    Linking,
    KeyboardAvoidingView
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as ImagePicker from 'expo-image-picker';
import { listMyTickets, createTicket, updateTicket, updateTicketStatus, listStaffForAllocation, API_BASE_URL } from '../config/api';
import AsyncStorage from '@react-native-async-storage/async-storage';
import dayjs from 'dayjs';
import CustomDatePicker from '../components/CustomDatePicker';
import { notifySuccess, notifyError } from '../utils/notify';

const STATUS_OPTIONS = [
    { label: 'All', value: 'ALL', color: '#1E293B', bg: '#F1F5F9' },
    { label: 'Schedule', value: 'SCHEDULE', color: '#6366F1', bg: '#EEF2FF' },
    { label: 'In Progress', value: 'IN_PROGRESS', color: '#F59E0B', bg: '#FFFBEB' },
    { label: 'Review', value: 'REVIEW', color: '#8B5CF6', bg: '#F5F3FF' },
    { label: 'Done', value: 'DONE', color: '#10B981', bg: '#ECFDF5' },
];

const PRIORITY_OPTIONS = ['LOW', 'MEDIUM', 'HIGH'];

const getTicketAssignees = (ticket) => {
    const assignedStaff = Array.isArray(ticket?.assignedStaff) ? ticket.assignedStaff : [];
    if (ticket?.assignee && !assignedStaff.some(member => String(member.id) === String(ticket.assignee.id))) {
        return [ticket.assignee, ...assignedStaff];
    }
    return assignedStaff;
};

export default function TicketScreen({ navigation, route }) {
    const [tickets, setTickets] = useState([]);
    const [staff, setStaff] = useState([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [filterTab, setFilterTab] = useState(route?.params?.initialStatus || 'ALL');
    const [selectedDate, setSelectedDate] = useState(dayjs());
    const [scopeFilter, setScopeFilter] = useState('ALL'); // 'ALL' | 'TODAY' | 'DATE'
    const [showDatePickerModal, setShowDatePickerModal] = useState(false);

    // Modal States
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [showDetailModal, setShowDetailModal] = useState(false);
    const [selectedTicket, setSelectedTicket] = useState(null);

    // New Ticket State
    const [newTitle, setNewTitle] = useState('');
    const [newDesc, setNewDesc] = useState('');
    const [newPriority, setNewPriority] = useState('MEDIUM');
    const [newAllocatedToIds, setNewAllocatedToIds] = useState([]);
    const [newStaffSearch, setNewStaffSearch] = useState('');
    const [showStaffDropdown, setShowStaffDropdown] = useState(false);
    const [newDueDate, setNewDueDate] = useState(new Date());
    const [newTicketId, setNewTicketId] = useState('');
    const [attachment, setAttachment] = useState(null);
    const [showDatePicker, setShowDatePicker] = useState(false);

    // Update State
    const [updateRemarks, setUpdateRemarks] = useState('');
    const [currentUser, setCurrentUser] = useState(null);
    const [isEditMode, setIsEditMode] = useState(false);
    const [editingTicketId, setEditingTicketId] = useState(null);
    const [currentPage, setCurrentPage] = useState(1);
    const itemsPerPage = 3;

    useEffect(() => {
        fetchData();
    }, []);

    const handleNavigateDate = (direction) => {
        setSelectedDate(prev => direction === 'prev' ? prev.subtract(1, 'day') : prev.add(1, 'day'));
        setScopeFilter('DATE');
        setCurrentPage(1);
    };

    const handlePrintTicketsPdf = async () => {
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
            }

            if (filterTab && filterTab !== 'ALL') {
                params.push(`status=${encodeURIComponent(filterTab)}`);
            }

            const queryString = params.length > 0 ? `?${params.join('&')}` : '';
            const url = `${baseURL}/tickets/report/pdf${queryString}`;

            if (Platform.OS === 'web' && typeof window !== 'undefined') {
                window.open(url, '_blank');
            } else {
                await Linking.openURL(url);
            }
        } catch (e) {
            console.error('Error opening tickets PDF:', e);
            notifyError('Failed to open tickets PDF');
        }
    };

    const getTicketDateStr = (raw) => {
        if (!raw) return '';
        if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) {
            return raw.trim();
        }
        return dayjs(raw).format('YYYY-MM-DD');
    };

    const isTicketOnDate = (ticket, targetDate) => {
        const raw = ticket.dueDate || ticket.date || ticket.createdAt;
        if (!raw) return false;
        return getTicketDateStr(raw) === targetDate.format('YYYY-MM-DD');
    };

    const dateFiltered = tickets.filter(t => {
        if (scopeFilter === 'ALL') return true;
        if (scopeFilter === 'TODAY') {
            return isTicketOnDate(t, dayjs());
        }
        if (scopeFilter === 'DATE') {
            return isTicketOnDate(t, selectedDate);
        }
        return true;
    });

    const filtered = dateFiltered.filter(t => {
        if (filterTab === 'ALL') return true;
        return t.status === filterTab;
    });
    const totalPages = Math.ceil(filtered.length / itemsPerPage);
    const paginated = filtered.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

    useEffect(() => {
        if (route?.params?.initialStatus) {
            setFilterTab(route.params.initialStatus);
        }
    }, [route?.params?.initialStatus]);

    const fetchData = async () => {
        try {
            const userStr = await AsyncStorage.getItem('user');
            if (userStr) setCurrentUser(JSON.parse(userStr));

            const [tData, sData] = await Promise.all([
                listMyTickets(),
                listStaffForAllocation()
            ]);
            setTickets(tData);
            setStaff(sData);
        } catch (e) {
            console.error(e);
        } finally {
            setLoading(false);
            setRefreshing(false);
            setCurrentPage(1);
        }
    };

    const onRefresh = () => {
        setRefreshing(true);
        fetchData();
    };

    const pickImage = async () => {
        let result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ImagePicker.MediaTypeOptions.Images,
            allowsEditing: false,
            quality: 0.7,
        });
        if (!result.canceled) {
            setAttachment(result.assets[0]);
        }
    };

    const takePhoto = async () => {
        const { status } = await ImagePicker.requestCameraPermissionsAsync();
        if (status !== 'granted') {
            Alert.alert('Permission denied', 'Camera access is required to take photos');
            return;
        }
        let result = await ImagePicker.launchCameraAsync({
            allowsEditing: false,
            quality: 0.7,
        });
        if (!result.canceled) {
            setAttachment(result.assets[0]);
        }
    };

    const handleCreate = async () => {
        if (!newTitle?.trim() || newAllocatedToIds.length === 0 || !newTicketId?.trim()) {
            notifyError('Please enter Title, Ticket ID and select staff');
            return;
        }
        try {
            const dueDateStr = newDueDate ? dayjs(newDueDate).format('YYYY-MM-DD') : '';
            let payload;
            if (attachment && attachment.uri) {
                const formData = new FormData();
                formData.append('title', newTitle.trim());
                formData.append('ticketId', newTicketId.trim());
                formData.append('description', (newDesc || '').trim());
                formData.append('priority', newPriority || 'MEDIUM');
                formData.append('allocatedTo', String(newAllocatedToIds[0]));
                formData.append('allocatedToIds', JSON.stringify(newAllocatedToIds));
                if (dueDateStr) formData.append('dueDate', dueDateStr);

                const fileName = attachment.fileName || attachment.uri.split('/').pop() || 'ticket_attachment.jpg';
                const mimeType = attachment.mimeType || 'image/jpeg';
                if (Platform.OS === 'web') {
                    const r = await fetch(attachment.uri);
                    const blob = await r.blob();
                    formData.append('attachment', new File([blob], fileName, { type: blob.type || mimeType }));
                } else {
                    formData.append('attachment', {
                        uri: attachment.uri,
                        name: fileName,
                        type: mimeType,
                    });
                }
                payload = formData;
            } else {
                payload = {
                    title: newTitle.trim(),
                    ticketId: newTicketId.trim(),
                    description: (newDesc || '').trim(),
                    priority: newPriority || 'MEDIUM',
                    allocatedTo: Number(newAllocatedToIds[0]),
                    allocatedToIds: newAllocatedToIds,
                    dueDate: dueDateStr || null,
                };
            }

            if (isEditMode) {
                await updateTicket(editingTicketId, payload);
            } else {
                await createTicket(payload);
            }

            notifySuccess(isEditMode ? 'Ticket updated successfully' : 'Ticket assigned successfully');
            setShowCreateModal(false);
            resetCreateForm();
            fetchData();
        } catch (e) {
            const errMsg = e?.response?.data?.message || e?.message || `Failed to ${isEditMode ? 'update' : 'create'} ticket`;
            notifyError(errMsg);
        }
    };

    const openEditModal = (ticket) => {
        setIsEditMode(true);
        setEditingTicketId(ticket.id);
        setNewTitle(ticket.title || '');
        setNewTicketId(ticket.ticketId || '');
        setAttachment(null);
        setNewDesc(ticket.description || '');
        setNewPriority(ticket.priority || 'MEDIUM');
        const assignedIds = getTicketAssignees(ticket)
            .map(member => Number(member.id))
            .filter(id => Number.isInteger(id) && id > 0);
        if (ticket.allocatedTo && !assignedIds.includes(Number(ticket.allocatedTo))) {
            assignedIds.unshift(Number(ticket.allocatedTo));
        }
        setNewAllocatedToIds([...new Set(assignedIds)]);
        setNewStaffSearch('');
        setShowStaffDropdown(false);
        setNewDueDate(ticket.dueDate ? new Date(ticket.dueDate) : new Date());
        setShowCreateModal(true);
    };

    const resetCreateForm = () => {
        setNewTitle('');
        setNewTicketId('');
        setAttachment(null);
        setNewDesc('');
        setNewPriority('MEDIUM');
        setNewAllocatedToIds([]);
        setNewStaffSearch('');
        setShowStaffDropdown(false);
        setNewDueDate(new Date());
        setIsEditMode(false);
        setEditingTicketId(null);
    };

    const handleUpdateStatus = async (ticketId, newStatus) => {
        try {
            await updateTicketStatus(ticketId, { status: newStatus, remarks: updateRemarks });
            setShowDetailModal(false);
            setUpdateRemarks('');
            fetchData();
        } catch (e) {
            const errMsg = e?.response?.data?.message || e?.message || 'Failed to update ticket';
            notifyError(errMsg);
        }
    };

    const renderTicketItem = ({ item }) => {
        const currentStatus = STATUS_OPTIONS.find(s => s.value === item.status) || STATUS_OPTIONS[1];
        const isCreator = Number(item.allocatedBy) === Number(currentUser?.id);
        const assignedStaff = getTicketAssignees(item);
        const assignedIds = assignedStaff.map(member => Number(member.id));
        if (item.allocatedTo) assignedIds.push(Number(item.allocatedTo));
        const isAssignedToMe = assignedIds.includes(Number(currentUser?.id));
        const assigneeNames = assignedStaff.map(member => member.profile?.name).filter(Boolean);

        const isOverdue = item.dueDate && new Date(item.dueDate).setHours(0,0,0,0) < new Date().setHours(0,0,0,0) && item.status !== 'DONE';
        const isDueToday = item.dueDate && new Date(item.dueDate).setHours(0,0,0,0) === new Date().setHours(0,0,0,0) && item.status !== 'DONE';

        let closedByText = "CLOSED BY ADMIN";
        if (item.isClosed && item.closedBy?.profile?.name) {
            closedByText = `CLOSED BY ${item.closedBy.profile.name.toUpperCase()}`;
        }

        return (
            <TouchableOpacity
                style={styles.ticketCard}
                onPress={() => {
                    setSelectedTicket(item);
                    setUpdateRemarks(item.remarks || '');
                    setShowDetailModal(true);
                }}
            >
                <View style={styles.cardHeader}>
                    <View style={[styles.priorityBadge, { backgroundColor: getPriorityColor(item.priority) }]}>
                        <Text style={styles.priorityText}>{item.priority}</Text>
                    </View>
                    <View style={{ marginLeft: 8, paddingHorizontal: 6, paddingVertical: 2, backgroundColor: '#F3F4F6', borderRadius: 4 }}>
                        <Text style={{ fontSize: 9, fontWeight: '800', color: '#6B7280' }}>ID: {item.ticketId}</Text>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: currentStatus.bg }]}>
                        <Text style={[styles.statusBadgeText, { color: currentStatus.color }]}>{currentStatus.label}</Text>
                    </View>
                    {(isOverdue || isDueToday) && (
                        <View style={[styles.overdueBadge, { backgroundColor: isOverdue ? '#FEE2E2' : '#FEF3C7' }]}>
                            <Text style={[styles.overdueBadgeText, { color: isOverdue ? '#EF4444' : '#D97706' }]}>
                                {isOverdue ? 'OVERDUE' : 'DUE TODAY'}
                            </Text>
                        </View>
                    )}
                </View>

                <Text style={styles.ticketTitle}>{item.title}</Text>
                <Text style={styles.ticketDesc} numberOfLines={2}>{item.description}</Text>
                <Text style={styles.timestampText}>
                    Created: {new Date(item.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                </Text>
                {item.dueDate && (
                    <Text style={[styles.timestampText, { color: isOverdue ? '#EF4444' : '#6B7280' }]}>
                        Due Date: {new Date(item.dueDate).toLocaleDateString('en-IN', { dateStyle: 'medium' })}
                    </Text>
                )}

                {item.remarks ? (
                    <View style={styles.remarksBox}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                            <Text style={styles.remarksLabel}>
                                Update by {item.updater?.profile?.name || (item.updater ? 'Staff' : 'Unknown')}:
                            </Text>
                            <Text style={styles.remarksTime}>
                                {new Date(item.updatedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                            </Text>
                        </View>
                        <Text style={styles.remarksText}>{item.remarks}</Text>
                    </View>
                ) : null}

                <View style={styles.cardFooter}>
                    <Text style={styles.allocationText}>
                        To: <Text style={{ fontWeight: '700', color: '#374151' }}>{assigneeNames.join(', ') || 'Staff'}</Text>
                        {'  |  '}By: <Text style={{ fontWeight: '700', color: '#374151' }}>{item.creator?.profile?.name || 'Admin'}</Text>
                    </Text>
                    {((isCreator && !item.isClosed) || item.attachment) && (
                        <View style={styles.footerActionsRow}>
                            {isCreator && !item.isClosed && (
                                <TouchableOpacity style={styles.editBtn} onPress={() => openEditModal(item)}>
                                    <Text style={styles.editBtnText}>Edit</Text>
                                </TouchableOpacity>
                            )}
                            {item.attachment && (
                                <TouchableOpacity
                                    style={[styles.editBtn, { backgroundColor: '#ECFDF5', borderColor: '#10B981' }]}
                                    onPress={() => {
                                        const url = String(item.attachment).startsWith('http') ? item.attachment : `${API_BASE_URL}${item.attachment}`;
                                        if (Platform.OS === 'web' && typeof window !== 'undefined') {
                                            window.open(url, '_blank');
                                        } else {
                                            Linking.openURL(url).catch(() => notifyError('Cannot open attachment'));
                                        }
                                    }}
                                >
                                    <Text style={[styles.editBtnText, { color: '#10B981' }]}>View Attachment</Text>
                                </TouchableOpacity>
                            )}
                        </View>
                    )}
                </View>
                {item.isClosed && (
                    <View style={{ marginTop: 10, padding: 6, backgroundColor: '#FFF1F2', borderRadius: 8, alignItems: 'center' }}>
                        <Text style={{ color: '#E11D48', fontWeight: '800', fontSize: 10 }}>🔒 {closedByText}</Text>
                    </View>
                )}
            </TouchableOpacity>
        );
    };

    const getPriorityColor = (p) => {
        if (p === 'HIGH') return '#FEE2E2';
        if (p === 'MEDIUM') return '#FEF3C7';
        return '#F3F4F6';
    };

    const filteredTickets = tickets.filter(t => filterTab === 'ALL' || t.status === filterTab);
    const staffSearchTerm = newStaffSearch.trim().toLowerCase();
    const matchingStaff = staffSearchTerm.length > 0
        ? staff.filter(member => String(member.profile?.name || 'Unknown').toLowerCase().includes(staffSearchTerm))
        : staff;
    const filteredStaff = matchingStaff;

    return (
        <SafeAreaView style={styles.screen}>
            <View style={styles.header}>
                <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
                    <Image source={require('../assets/arrow.png')} style={styles.backIcon} />
                    <Text style={styles.headerTitle}>Tickets</Text>
                </TouchableOpacity>
            </View>

            {/* Date Range Filter Bar */}
            <View style={styles.dateFilterContainer}>
                {/* All Pill */}
                <TouchableOpacity
                    onPress={() => {
                        setScopeFilter('ALL');
                        setCurrentPage(1);
                    }}
                    style={[
                        styles.todayBtn,
                        scopeFilter === 'ALL' && styles.todayBtnActive
                    ]}
                >
                    <Text style={[styles.todayBtnText, scopeFilter === 'ALL' && styles.todayBtnTextActive]}>
                        All
                    </Text>
                </TouchableOpacity>

                {/* Today Pill */}
                <TouchableOpacity
                    onPress={() => {
                        setSelectedDate(dayjs());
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
                    (scopeFilter === 'TODAY' || scopeFilter === 'DATE') && styles.dateRangeCapsuleActive
                ]}>
                    <TouchableOpacity
                        onPress={() => handleNavigateDate('prev')}
                        style={styles.dateNavArrowBtn}
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    >
                        <Text style={styles.dateNavArrowText}>‹</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        onPress={() => setShowDatePickerModal(true)}
                        style={styles.dateNavCenterBtn}
                    >
                        <Text style={[styles.dateNavText, (scopeFilter === 'TODAY' || scopeFilter === 'DATE') && styles.dateNavTextActive]} numberOfLines={1}>
                            {scopeFilter === 'ALL' ? 'Pick Date ▾' : `${selectedDate.format('DD MMM YYYY')} ▾`}
                        </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        onPress={() => handleNavigateDate('next')}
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
                    onPress={handlePrintTicketsPdf}
                    style={styles.pdfDownloadBtn}
                >
                    <Text style={{ fontSize: 13, marginRight: 4 }}>📄</Text>
                    <Text style={styles.pdfDownloadBtnText}>PDF</Text>
                </TouchableOpacity>
            </View>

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

            <View style={styles.tabBarContainer}>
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
            </View>
            {loading && !refreshing ? (
                <ActivityIndicator size="large" color="#125EC9" style={{ marginTop: 50 }} />
            ) : (
                <FlatList
                    data={paginated}
                    keyExtractor={item => String(item.id)}
                    renderItem={renderTicketItem}
                    contentContainerStyle={styles.list}
                    refreshControl={
                        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
                    }
                    ListEmptyComponent={
                        <View style={styles.emptyBox}>
                            <Text style={styles.emptyText}>No {filterTab === 'ALL' ? '' : filterTab.toLowerCase().replace('_', ' ')} tickets found{scopeFilter !== 'ALL' ? ` for ${scopeFilter === 'TODAY' ? 'today' : selectedDate.format('DD MMM YYYY')}` : ''}</Text>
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
                onPress={() => setShowCreateModal(true)}
                activeOpacity={0.8}
            >
                <Text style={styles.fabText}>+</Text>
            </TouchableOpacity>

            <Modal visible={showCreateModal} animationType="slide" transparent>
                <KeyboardAvoidingView
                    behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                    style={styles.modalOverlay}
                >
                    <View style={styles.modalContent}>
                        <Text style={styles.modalHeader}>{isEditMode ? 'Edit Ticket' : 'Assign New Ticket'}</Text>
                        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 20 }}>
                            <Text style={styles.label}>Ticket ID (Mandatory & Unique)</Text>
                            <TextInput
                                style={styles.input}
                                placeholder="E.g. TKT-001"
                                value={newTicketId}
                                onChangeText={setNewTicketId}
                            />

                            <Text style={styles.label}>Title</Text>
                            <TextInput
                                style={styles.input}
                                placeholder="E.g. Fix login issue"
                                value={newTitle}
                                onChangeText={setNewTitle}
                            />

                            <Text style={styles.label}>Attachment</Text>
                            <View style={styles.attachmentRow}>
                                <TouchableOpacity style={styles.attachBtn} onPress={pickImage}>
                                    <Text style={styles.attachBtnText}>Gallery</Text>
                                </TouchableOpacity>
                                <TouchableOpacity style={styles.attachBtn} onPress={takePhoto}>
                                    <Text style={styles.attachBtnText}>Camera</Text>
                                </TouchableOpacity>
                                {attachment && (
                                    <View style={styles.attachmentBadge}>
                                        <Text style={styles.attachmentBadgeText}>Selected</Text>
                                        <TouchableOpacity onPress={() => setAttachment(null)}>
                                            <Text style={{ marginLeft: 5, color: '#EF4444' }}>✕</Text>
                                        </TouchableOpacity>
                                    </View>
                                )}
                            </View>

                            <Text style={styles.label}>Description</Text>
                            <TextInput
                                style={[styles.input, { height: 80 }]}
                                multiline
                                placeholder="Detail of the task..."
                                value={newDesc}
                                onChangeText={setNewDesc}
                            />

                            <Text style={styles.label}>Priority</Text>
                            <View style={styles.optionRow}>
                                {PRIORITY_OPTIONS.map(p => (
                                    <TouchableOpacity
                                        key={p}
                                        style={[styles.optionBtn, newPriority === p && styles.activeOption]}
                                        onPress={() => setNewPriority(p)}
                                    >
                                        <Text style={[styles.optionText, newPriority === p && styles.activeOptionText]}>{p}</Text>
                                    </TouchableOpacity>
                                ))}
                            </View>

                            <Text style={styles.label}>Allocate To</Text>
                            <View style={styles.selectedStaffList}>
                                {staff
                                    .filter(member => newAllocatedToIds.includes(Number(member.id)))
                                    .map(member => (
                                        <TouchableOpacity
                                            key={member.id}
                                            style={styles.selectedStaffChip}
                                            onPress={() => setNewAllocatedToIds(ids => ids.filter(id => id !== Number(member.id)))}
                                        >
                                            <Text style={styles.selectedStaffText}>{member.profile?.name || 'Unknown'}  ×</Text>
                                        </TouchableOpacity>
                                    ))}
                            </View>
                            <View style={styles.staffPicker}>
                                <View
                                    style={styles.staffSearchBox}
                                    onTouchStart={Platform.OS === 'web' ? undefined : () => setShowStaffDropdown(open => !open)}
                                    onPointerDown={Platform.OS === 'web' ? () => setShowStaffDropdown(open => !open) : undefined}
                                >
                                    <TextInput
                                        style={styles.staffSearchInput}
                                        placeholder="Search staff by name"
                                        value={newStaffSearch}
                                        onFocus={() => setShowStaffDropdown(true)}
                                        onChangeText={value => {
                                            setNewStaffSearch(value);
                                            setShowStaffDropdown(true);
                                        }}
                                        autoCapitalize="none"
                                        returnKeyType="search"
                                    />
                                    {newStaffSearch.length > 0 && (
                                        <TouchableOpacity
                                            style={styles.clearStaffSearch}
                                            onPress={() => {
                                                setNewStaffSearch('');
                                                setShowStaffDropdown(false);
                                            }}
                                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                        >
                                            <Text style={styles.clearStaffSearchText}>×</Text>
                                        </TouchableOpacity>
                                    )}
                                </View>
                                {showStaffDropdown && (
                                    <View style={styles.staffResults}>
                                        <Text style={styles.staffResultsTitle}>
                                            {matchingStaff.length} {matchingStaff.length === 1 ? 'staff member' : 'staff members'}
                                        </Text>
                                        {filteredStaff.length > 0 ? (
                                            <ScrollView
                                                style={styles.staffResultsList}
                                                nestedScrollEnabled
                                                keyboardShouldPersistTaps="handled"
                                            >
                                                {filteredStaff.map(member => {
                                                    const isSelected = newAllocatedToIds.includes(Number(member.id));
                                                    const memberName = String(member.profile?.name || 'Unknown');
                                                    const subtitle = [member.profile?.designation, member.profile?.department]
                                                        .filter(Boolean)
                                                        .join(' · ');
                                                    return (
                                                        <TouchableOpacity
                                                            key={member.id}
                                                            style={[styles.staffResult, isSelected && styles.activeStaffResult]}
                                                            onPress={() => {
                                                                const memberId = Number(member.id);
                                                                setNewAllocatedToIds(ids => isSelected
                                                                    ? ids.filter(id => id !== memberId)
                                                                    : [...ids, memberId]);
                                                            }}
                                                        >
                                                            <View style={[styles.staffAvatar, isSelected && styles.activeStaffAvatar]}>
                                                                <Text style={[styles.staffAvatarText, isSelected && styles.activeStaffResultText]}>
                                                                    {memberName.charAt(0).toUpperCase()}
                                                                </Text>
                                                            </View>
                                                            <View style={styles.staffResultInfo}>
                                                                <Text style={[styles.staffResultText, isSelected && styles.activeStaffResultText]}>
                                                                    {memberName}
                                                                </Text>
                                                                {!!subtitle && <Text style={styles.staffResultSubtitle}>{subtitle}</Text>}
                                                            </View>
                                                            <View style={[styles.staffCheck, isSelected && styles.activeStaffCheck]}>
                                                                {isSelected && <Text style={styles.staffCheckText}>✓</Text>}
                                                            </View>
                                                        </TouchableOpacity>
                                                    );
                                                })}
                                            </ScrollView>
                                        ) : (
                                            <Text style={styles.noStaffResults}>No staff found. Try another name.</Text>
                                        )}
                                        <TouchableOpacity
                                            style={styles.staffDropdownDone}
                                            onPress={() => setShowStaffDropdown(false)}
                                        >
                                            <Text style={styles.staffDropdownDoneText}>Done</Text>
                                        </TouchableOpacity>
                                    </View>
                                )}
                            </View>

                            <Text style={styles.label}>Due Date</Text>
                            <TouchableOpacity
                                style={styles.input}
                                onPress={() => setShowDatePicker(true)}
                            >
                                <Text style={{ color: newDueDate ? '#1F2937' : '#9CA3AF' }}>
                                    {newDueDate.toLocaleDateString('en-IN', { dateStyle: 'medium' })}
                                </Text>
                            </TouchableOpacity>

                            {showDatePicker && (
                                Platform.OS === 'web' ? (
                                    <CustomDatePicker
                                        visible={showDatePicker}
                                        initialDate={newDueDate || new Date()}
                                        onClose={() => setShowDatePicker(false)}
                                        onSelect={(d) => d && setNewDueDate(d)}
                                    />
                                ) : (
                                    <DateTimePicker
                                        value={newDueDate || new Date()}
                                        mode="date"
                                        display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                                        onChange={(event, selectedDate) => {
                                            setShowDatePicker(false);
                                            if (selectedDate) {
                                                setNewDueDate(selectedDate);
                                            }
                                        }}
                                    />
                                )
                            )}
                        </ScrollView>

                        <View style={styles.modalFooter}>
                            <TouchableOpacity 
                                onPress={() => { setShowCreateModal(false); resetCreateForm(); }} 
                                style={styles.cancelBtn}
                            >
                                <Text style={styles.cancelText}>Cancel</Text>
                            </TouchableOpacity>
                            <TouchableOpacity onPress={handleCreate} style={styles.submitBtn}>
                                <Text style={styles.submitText}>{isEditMode ? 'Update Ticket' : 'Assign Ticket'}</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </KeyboardAvoidingView>
            </Modal>

            <Modal visible={showDetailModal} animationType="fade" transparent>
                <KeyboardAvoidingView
                    behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                    style={styles.modalOverlay}
                >
                    <View style={[styles.modalContent, { maxHeight: '80%' }]}>
                        {selectedTicket && (
                            <>
                                <Text style={styles.modalHeader}>{selectedTicket.title}</Text>
                                <ScrollView showsVerticalScrollIndicator={false}>
                                    <Text style={styles.detailDesc}>{selectedTicket.description || 'No description'}</Text>

                                    <View style={styles.detailMeta}>
                                        <Text style={styles.metaLabel}>Assigned By: <Text style={styles.metaValue}>{selectedTicket.creator?.profile?.name || '-'}</Text></Text>
                                        <Text style={styles.metaLabel}>Assigned To: <Text style={styles.metaValue}>
                                            {getTicketAssignees(selectedTicket)
                                                .map(member => member.profile?.name)
                                                .filter(Boolean)
                                                .join(', ') || '-'}
                                        </Text></Text>
                                        {selectedTicket.updater && (
                                            <Text style={styles.metaLabel}>Last Updated By: <Text style={styles.metaValue}>{selectedTicket.updater?.profile?.name || '-'}</Text></Text>
                                        )}
                                    </View>

                                    <Text style={[styles.label, { marginTop: 20 }]}>Remarks (Update as progress happens)</Text>
                                    <TextInput
                                        style={[styles.input, { height: 60 }, selectedTicket.isClosed && { opacity: 0.6 }]}
                                        multiline
                                        editable={!selectedTicket.isClosed}
                                        placeholder="Your latest update..."
                                        value={updateRemarks}
                                        onChangeText={setUpdateRemarks}
                                    />

                                    {selectedTicket.attachment && (
                                        <View style={{ marginTop: 16 }}>
                                            <Text style={styles.label}>Attachment</Text>
                                            <TouchableOpacity 
                                                style={styles.attachBtn} 
                                                onPress={() => {
                                                    const url = `${API_BASE_URL}${selectedTicket.attachment}`;
                                                    Linking.openURL(url).catch(err => Alert.alert('Error', 'Cannot open link'));
                                                }}
                                            >
                                                <Text style={styles.attachBtnText}>View Attachment</Text>
                                            </TouchableOpacity>
                                        </View>
                                    )}

                                    <Text style={styles.label}>Change Status To:</Text>
                                    <View style={styles.statusRow}>
                                        {STATUS_OPTIONS.filter(s => s.value !== 'ALL').map(s => (
                                            <TouchableOpacity
                                                key={s.value}
                                                disabled={selectedTicket.isClosed}
                                                style={[
                                                    styles.statusBtn,
                                                    { borderColor: s.color },
                                                    selectedTicket.status === s.value && { backgroundColor: s.color },
                                                    selectedTicket.isClosed && { opacity: 0.5 }
                                                ]}
                                                onPress={() => {
                                                    if (selectedTicket.isClosed) {
                                                        Alert.alert('Locked', 'This ticket is closed by admin and cannot be modified');
                                                        return;
                                                    }
                                                    handleUpdateStatus(selectedTicket.id, s.value);
                                                }}
                                            >
                                                <Text style={[styles.statusBtnText, { color: s.color }, selectedTicket.status === s.value && { color: '#fff' }]}>{s.label}</Text>
                                            </TouchableOpacity>
                                        ))}
                                    </View>
                                    {selectedTicket.isClosed && (
                                        <View style={{ marginTop: 20, padding: 12, backgroundColor: '#FFF1F2', borderRadius: 12, alignItems: 'center' }}>
                                            <Text style={{ color: '#E11D48', fontWeight: '800', fontSize: 13 }}>
                                                🔒 {selectedTicket.closedBy?.profile?.name ? `CLOSED BY ${selectedTicket.closedBy.profile.name.toUpperCase()}` : 'CLOSED BY ADMIN'}
                                            </Text>
                                            <Text style={{ color: '#E11D48', fontSize: 11, marginTop: 2 }}>This ticket is finished and locked</Text>
                                        </View>
                                    )}
                                </ScrollView>

                                <TouchableOpacity onPress={() => setShowDetailModal(false)} style={styles.closeBtn}>
                                    <Text style={styles.closeText}>Close</Text>
                                </TouchableOpacity>
                            </>
                        )}
                    </View>
                </KeyboardAvoidingView>
            </Modal>

        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: '#F9FAFB' },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: 16,
        backgroundColor: '#fff',
        borderBottomWidth: 1,
        borderBottomColor: '#F3F4F6',
    },
    backBtn: { flexDirection: 'row', alignItems: 'center' },
    backIcon: { width: 18, height: 12, marginRight: 10, tintColor: '#125EC9' },
    headerTitle: { fontSize: 18, fontWeight: '800', color: '#111827' },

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
    fabText: {
        color: '#fff',
        fontSize: 32,
        marginTop: -4,
    },

    dateFilterContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingTop: 10,
        paddingBottom: 6,
        gap: 8,
        backgroundColor: '#FFFFFF',
    },
    todayBtn: {
        paddingHorizontal: 12,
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
        fontSize: 12,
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
        width: 26,
        height: 26,
        borderRadius: 13,
        alignItems: 'center',
        justifyContent: 'center',
    },
    dateNavArrowText: {
        fontSize: 18,
        fontWeight: '700',
        color: '#475467',
        lineHeight: 20,
    },
    dateNavCenterBtn: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    dateNavText: {
        fontSize: 12,
        color: '#475467',
        fontWeight: '500',
    },
    dateNavTextActive: {
        color: '#125EC9',
        fontWeight: '600',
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
    pdfDownloadBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#0F3B8C',
        paddingHorizontal: 10,
        paddingVertical: 7,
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
    tabBarContainer: {
        backgroundColor: '#fff',
        borderBottomWidth: 1,
        borderBottomColor: '#F3F4F6',
        flexShrink: 0,
        height: 52,
        justifyContent: 'center',
    },
    tabBarWrapper: {
        flexGrow: 0,
        height: 52,
    },
    tabBar: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 8,
        paddingHorizontal: 12,
        gap: 8,
    },
    tab: {
        paddingVertical: 7,
        paddingHorizontal: 14,
        minHeight: 34,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 10,
        backgroundColor: '#F9FAFB',
        borderWidth: 1,
        borderColor: '#E5E7EB',
    },
    activeTab: { backgroundColor: '#125EC9', borderColor: '#125EC9' },
    tabText: { fontSize: 11, lineHeight: 15, fontWeight: '700', color: '#6B7280', textTransform: 'uppercase', includeFontPadding: false },
    activeTabText: { color: '#fff' },

    list: { padding: 16 },
    ticketCard: {
        backgroundColor: '#fff',
        borderRadius: 16,
        padding: 16,
        marginBottom: 16,
        elevation: 2,
        shadowColor: '#000',
        shadowOpacity: 0.05,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 2 },
    },
    cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 12 },
    priorityBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
    priorityText: { fontSize: 10, fontWeight: '800', color: '#4B5563' },
    statusBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
    statusBadgeText: { fontSize: 10, fontWeight: '800' },
    overdueBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, marginLeft: 8 },
    overdueBadgeText: { fontSize: 10, fontWeight: '800' },
    ticketTitle: { fontSize: 16, fontWeight: '800', color: '#1F2937', marginBottom: 4 },
    ticketDesc: { fontSize: 13, color: '#6B7280', marginBottom: 12, lineHeight: 18 },

    remarksBox: {
        backgroundColor: '#F3F4F6',
        padding: 10,
        borderRadius: 12,
        marginBottom: 12,
        borderLeftWidth: 4,
        borderLeftColor: '#D1D5DB'
    },
    remarksLabel: { fontSize: 10, fontWeight: '800', color: '#6B7280', textTransform: 'uppercase' },
    remarksTime: { fontSize: 9, fontWeight: '600', color: '#9CA3AF' },
    remarksText: { fontSize: 13, color: '#374151', fontStyle: 'italic', marginTop: 2 },

    timestampText: { fontSize: 10, color: '#9CA3AF', marginBottom: 8, fontStyle: 'italic' },

    cardFooter: { flexDirection: 'column', borderTopWidth: 1, borderTopColor: '#F3F4F6', paddingTop: 10, gap: 8 },
    footerActionsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
    allocationText: { fontSize: 11, color: '#9CA3AF' },

    modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
    modalContent: { 
        backgroundColor: '#fff', 
        borderTopLeftRadius: 32, 
        borderTopRightRadius: 32, 
        padding: 24, 
        minHeight: '60%',
        maxHeight: '92%',
        paddingBottom: Platform.OS === 'ios' ? 40 : 30,
    },
    modalHeader: { fontSize: 20, fontWeight: '900', color: '#111827', marginBottom: 20 },
    label: { fontSize: 12, color: '#6B7280', fontWeight: '800', marginBottom: 8, textTransform: 'uppercase' },
    input: { backgroundColor: '#F9FAFB', borderWidth: 1, borderColor: '#F3F4F6', borderRadius: 12, padding: 12, marginBottom: 16, fontSize: 14 },

    optionRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
    optionBtn: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: 10, borderWidth: 1, borderColor: '#F3F4F6' },
    activeOption: { backgroundColor: '#EBF3FF', borderColor: '#125EC9' },
    optionText: { fontSize: 12, fontWeight: '700', color: '#6B7280' },
    activeOptionText: { color: '#125EC9' },

    selectedStaffList: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
    selectedStaffChip: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 16, backgroundColor: '#EBF3FF' },
    selectedStaffText: { fontSize: 11, fontWeight: '700', color: '#125EC9' },
    staffPicker: { position: 'relative', zIndex: 5, marginBottom: 20 },
    staffSearchBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F9FAFB', borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 12 },
    staffSearchInput: { flex: 1, padding: 12, fontSize: 14 },
    clearStaffSearch: { paddingHorizontal: 12, paddingVertical: 6 },
    clearStaffSearchText: { color: '#6B7280', fontSize: 20, lineHeight: 22 },
    staffResults: { position: 'absolute', top: 48, left: 0, right: 0, zIndex: 20, elevation: 10, maxHeight: 250, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 12, overflow: 'hidden', shadowColor: '#111827', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.16, shadowRadius: 12 },
    staffResultsTitle: { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 6, color: '#6B7280', fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
    staffResultsList: { maxHeight: 204 },
    staffResult: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: '#F3F4F6', gap: 10 },
    activeStaffResult: { backgroundColor: '#F3F8FF' },
    staffAvatar: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#EEF2FF', alignItems: 'center', justifyContent: 'center' },
    activeStaffAvatar: { backgroundColor: '#DCEBFF' },
    staffAvatarText: { fontSize: 12, fontWeight: '800', color: '#125EC9' },
    staffResultInfo: { flex: 1 },
    staffResultText: { fontSize: 12, fontWeight: '600', color: '#4B5563' },
    activeStaffResultText: { color: '#125EC9' },
    staffResultSubtitle: { marginTop: 2, color: '#9CA3AF', fontSize: 10 },
    staffCheck: { width: 20, height: 20, borderRadius: 10, borderWidth: 1, borderColor: '#D1D5DB', alignItems: 'center', justifyContent: 'center' },
    activeStaffCheck: { backgroundColor: '#125EC9', borderColor: '#125EC9' },
    staffCheckText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
    noStaffResults: { paddingHorizontal: 12, paddingVertical: 14, color: '#9CA3AF', fontSize: 12 },
    staffDropdownDone: { alignItems: 'center', paddingVertical: 10, borderTopWidth: 1, borderTopColor: '#F3F4F6' },
    staffDropdownDoneText: { color: '#125EC9', fontSize: 12, fontWeight: '800' },

    modalFooter: { flexDirection: 'row', gap: 12, marginTop: 10 },
    cancelBtn: { flex: 1, paddingVertical: 14, alignItems: 'center', borderRadius: 16 },
    cancelText: { color: '#6B7280', fontWeight: '700' },
    submitBtn: { flex: 2, backgroundColor: '#125EC9', paddingVertical: 14, alignItems: 'center', borderRadius: 16 },
    submitText: { color: '#fff', fontWeight: '800' },

    detailDesc: { fontSize: 15, color: '#4B5563', lineHeight: 22, marginBottom: 20 },
    detailMeta: { backgroundColor: '#F9FAFB', padding: 12, borderRadius: 12, gap: 4 },
    metaLabel: { fontSize: 12, color: '#6B7280', fontWeight: '600' },
    metaValue: { color: '#111827', fontWeight: '700' },

    statusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
    statusBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, borderWidth: 1 },
    statusBtnText: { fontSize: 12, fontWeight: '700' },

    closeBtn: { marginTop: 24, paddingVertical: 14, alignItems: 'center', borderTopWidth: 1, borderTopColor: '#F3F4F6' },
    closeText: { color: '#125EC9', fontWeight: '800' },

    emptyBox: { padding: 40, alignItems: 'center' },
    emptyText: { color: '#9CA3AF', fontSize: 14, fontWeight: '600' },
    editBtn: {
        paddingHorizontal: 12,
        paddingVertical: 5,
        backgroundColor: '#EEF2FF',
        borderRadius: 8,
        borderWidth: 1,
        borderColor: '#6366F1',
    },
    editBtnText: {
        fontSize: 11,
        color: '#6366F1',
        fontWeight: '800',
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
    attachmentRow: { flexDirection: 'row', gap: 10, marginBottom: 16, alignItems: 'center' },
    attachBtn: { 
        paddingHorizontal: 16, 
        paddingVertical: 10, 
        borderRadius: 10, 
        backgroundColor: '#EEF2FF',
        borderWidth: 1,
        borderColor: '#125EC9'
    },
    attachBtnText: { color: '#125EC9', fontSize: 12, fontWeight: '700' },
    attachmentBadge: { 
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingVertical: 4,
        backgroundColor: '#ECFDF5',
        borderRadius: 6,
        borderWidth: 1,
        borderColor: '#10B981'
    },
    attachmentBadgeText: { fontSize: 10, color: '#10B981', fontWeight: '800' }
});
