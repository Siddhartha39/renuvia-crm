import { readRecords, scopedQuery } from '../lib/records';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  writeBatch,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { getAccessScope, isRecordAssignedToCurrentUser } from '../lib/accessScope';
import { normalizePhoneNumber } from '../utils/validation';
import { logAudit } from './auditService';

const CUSTOMERS_COLLECTION = 'customers';

// Clean out legacy demo storage
if (typeof window !== 'undefined') {
  try {
    localStorage.removeItem('renuvia_demo_auth');
    localStorage.removeItem('galaxy_demo_auth');
    localStorage.removeItem('renuvia_crm_customers');
    localStorage.removeItem('renuvia_crm_call_logs');
    localStorage.removeItem('renuvia_crm_follow_ups');
    localStorage.removeItem('renuvia_crm_audit_logs');
    localStorage.removeItem('renuvia_crm_is_standby');
  } catch (e) {
    // Ignore error
  }
}

/**
 * Check if a phone number already exists in customers
 */
export async function checkDuplicatePhone(phone, excludeDocId = null) {
  const norm = normalizePhoneNumber(phone);
  if (!norm) return null;

  try {
    const q = query(
      scopedQuery(CUSTOMERS_COLLECTION),
      where('normalizedPhone', '==', norm),
      limit(2)
    );
    const snap = await getDocs(q);
    const duplicates = snap.docs
      .filter(doc => doc.id !== excludeDocId)
      .map(doc => ({ id: doc.id, ...doc.data() }));

    return duplicates.length > 0 ? duplicates[0] : null;
  } catch (error) {
    console.warn('Duplicate check skipped:', error);
    return null;
  }
}

/**
 * Create a new customer record directly in Cloud Firestore
 */
export async function createCustomer(data, user) {
  const normPhone = normalizePhoneNumber(data.phone);
  const normAltPhone = data.alternatePhone ? normalizePhoneNumber(data.alternatePhone) : '';
  const normWhatsApp = data.whatsAppNumber ? normalizePhoneNumber(data.whatsAppNumber) : (normPhone || '');

  const customerDocRef = doc(collection(db, CUSTOMERS_COLLECTION));
  const customerId = data.customerId || `RR-${customerDocRef.id}`;

  const customerRecord = {
    customerId,
    fullName: data.fullName?.trim() || 'Unknown',
    contactPersonName: data.contactPersonName?.trim() || '',
    designation: data.designation?.trim() || '',
    phone: data.phone?.trim() || '',
    normalizedPhone: normPhone,
    alternatePhone: data.alternatePhone?.trim() || '',
    normalizedAltPhone: normAltPhone,
    whatsAppNumber: data.whatsAppNumber?.trim() || normWhatsApp,
    email: data.email?.trim() || '',
    city: data.city?.trim() || 'Kanpur',
    address: data.address?.trim() || '',
    source: data.source || 'Walk-in Store',
    interest: data.interest || 'Laptops',
    requirement: data.requirement?.trim() || '',
    budget: data.budget ? Number(data.budget) : null,
    leadCategory: data.leadCategory || '',
    leadStatus: data.leadStatus || 'New',
    assignedTo: (data.assignedTo || user.email).trim().toLowerCase(),
    assignedToName: data.assignedToName || user?.displayName || 'Unassigned',
    lastCallAt: null,
    lastCallOutcome: null,
    nextFollowUpDate: data.nextFollowUpDate || null,
    latestFeedback: data.latestFeedback || '',
    internalNotes: data.internalNotes?.trim() || '',
    createdBy: user?.email || 'System',
    updatedBy: user?.email || 'System',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(customerDocRef, customerRecord);

  // If initial follow-up date was scheduled, create follow-up task document in Firestore
  if (data.nextFollowUpDate && customerRecord.leadStatus !== 'Do Not Contact') {
    const followUpRef = doc(collection(db, 'followUps'));
    batch.set(followUpRef, {
      customerId: customerDocRef.id,
      customerCustomId: customerId,
      customerNameSnapshot: customerRecord.fullName,
      customerPhoneSnapshot: customerRecord.phone,
      leadCategory: customerRecord.leadCategory,
      requirement: customerRecord.requirement,
      purpose: 'Initial Follow-up after registration',
      dueDate: data.nextFollowUpDate,
      status: 'Pending',
      assignedTo: customerRecord.assignedTo,
      createdBy: user?.email || 'System',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      rescheduleHistory: [],
    });
  }
  await batch.commit();

  // Audit
  await logAudit({
    action: 'CREATE_CUSTOMER',
    targetType: 'customer',
    targetId: customerDocRef.id,
    targetName: customerRecord.fullName,
    details: { customerId, phone: customerRecord.phone, leadCategory: customerRecord.leadCategory },
    user,
  });

  return { id: customerDocRef.id, ...customerRecord };
}

/**
 * Update an existing customer record
 */
async function saveAssignment(customerRef, changes) {
  if (!changes.assignedTo) return updateDoc(customerRef, changes);
  changes.assignedTo = changes.assignedTo.trim().toLowerCase();
  const tasks = await getDocs(scopedQuery('followUps',
    where('customerId', '==', customerRef.id), where('status', '==', 'Pending')));
  const batch = writeBatch(db);
  batch.update(customerRef, changes);
  tasks.forEach(task => batch.update(task.ref, {
    assignedTo: changes.assignedTo, updatedAt: serverTimestamp(),
  }));
  await batch.commit();
}

export async function updateCustomer(docId, updates, user) {
  const cleanUpdates = { ...updates };
  if (cleanUpdates.phone) {
    cleanUpdates.normalizedPhone = normalizePhoneNumber(cleanUpdates.phone);
  }
  if (cleanUpdates.alternatePhone) {
    cleanUpdates.normalizedAltPhone = normalizePhoneNumber(cleanUpdates.alternatePhone);
  }
  if (cleanUpdates.budget !== undefined && cleanUpdates.budget !== '') {
    cleanUpdates.budget = Number(cleanUpdates.budget);
  }

  delete cleanUpdates.id;
  delete cleanUpdates.createdAt;
  delete cleanUpdates.createdBy;
  cleanUpdates.updatedAt = serverTimestamp();
  cleanUpdates.updatedBy = user?.email || 'System';

  const customerRef = doc(db, CUSTOMERS_COLLECTION, docId);
  await saveAssignment(customerRef, cleanUpdates);

  await logAudit({
    action: 'UPDATE_CUSTOMER',
    targetType: 'customer',
    targetId: docId,
    targetName: updates.fullName || 'Customer',
    details: { updatedFields: Object.keys(cleanUpdates) },
    user,
  });

  return { id: docId, ...cleanUpdates };
}

/**
 * Transfer a lead from current staff member to another staff member
 */
export async function transferLead(docId, { targetEmail, targetName, note = '' }, user) {
  if (!docId || !targetEmail) {
    throw new Error('Target staff member is required for lead transfer.');
  }

  const customerRef = doc(db, CUSTOMERS_COLLECTION, docId);
  const existingSnap = await getDoc(customerRef);
  const existingData = existingSnap.exists() ? existingSnap.data() : {};
  const previousAssignee = existingData.assignedTo || 'Unassigned';

  const updatePayload = {
    assignedTo: targetEmail.trim(),
    assignedToName: targetName?.trim() || targetEmail.split('@')[0],
    lastTransferredBy: user?.email || 'System',
    lastTransferredAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: user?.email || 'System',
  };

  if (note.trim()) {
    const prefix = existingData.internalNotes ? `${existingData.internalNotes}\n` : '';
    updatePayload.internalNotes = `${prefix}[Lead Transfer ${previousAssignee} → ${targetEmail}]: ${note.trim()}`;
  }

  await saveAssignment(customerRef, updatePayload);

  await logAudit({
    action: 'TRANSFER_LEAD',
    targetType: 'customer',
    targetId: docId,
    targetName: existingData.fullName || 'Client',
    details: {
      fromStaff: previousAssignee,
      toStaff: targetEmail.trim(),
      toStaffName: targetName?.trim() || '',
      note: note.trim(),
    },
    user,
  });

  return { id: docId, ...existingData, ...updatePayload };
}

/**
 * Delete a customer record (Admin only)
 */
export async function deleteCustomer(docId, user) {
  const customerRef = doc(db, CUSTOMERS_COLLECTION, docId);
  await deleteDoc(customerRef);

  await logAudit({
    action: 'DELETE_CUSTOMER',
    targetType: 'customer',
    targetId: docId,
    user,
  });

  return true;
}

/**
 * Get single customer document by ID
 */
export async function getCustomerById(docId) {
  try {
    const customerRef = doc(db, CUSTOMERS_COLLECTION, docId);
    const snap = await getDoc(customerRef);
    if (snap.exists()) {
      return { id: snap.id, ...snap.data() };
    }
  } catch (error) {
    console.error('Error getting customer:', error);
  }
  return null;
}

/**
 * Get customers from Firestore with filtering, searching, and sorting
 */
export async function getCustomers({
  category = null,
  status = null,
  assignedTo = null,
  search = '',
  limitCount = null,
} = {}) {
  try {
    const snap = await readRecords(CUSTOMERS_COLLECTION);
    const list = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));

    const filtered = filterAndSearchCustomers(list, { category, status, assignedTo, search });
    return limitCount ? filtered.slice(0, limitCount) : filtered;
  } catch (error) {
    console.error('Error fetching customers from Firestore:', error);
    return [];
  }
}

function filterAndSearchCustomers(list, { category, status, assignedTo, search }) {
  let results = [...list];

  // Strict per-staff isolation: non-admin staff only see leads assigned to their email
  const scope = getAccessScope();
  if (!scope.isAdmin && scope.email) {
    results = results.filter(c =>
      isRecordAssignedToCurrentUser(c.assignedTo) ||
      isRecordAssignedToCurrentUser(c.assignedToEmail)
    );
  }

  if (assignedTo && assignedTo !== 'All') {
    const target = assignedTo.trim().toLowerCase();
    results = results.filter(c => 
      c.assignedTo?.trim().toLowerCase() === target || 
      c.assignedToEmail?.trim().toLowerCase() === target
    );
  }

  if (category && category !== 'All') {
    if (category === 'Unassigned' || category === 'None' || category === 'Empty') {
      results = results.filter(c => !c.leadCategory || c.leadCategory === 'Unassigned' || c.leadCategory === '');
    } else {
      results = results.filter(c => c.leadCategory === category);
    }
  }
  if (status && status !== 'All') {
    results = results.filter(c => c.leadStatus === status);
  }

  if (search && search.trim()) {
    const term = search.trim().toLowerCase();
    const normTerm = normalizePhoneNumber(term);

    results = results.filter(cust => {
      const nameMatch = cust.fullName?.toLowerCase().includes(term);
      const contactMatch = cust.contactPersonName?.toLowerCase().includes(term);
      const desigMatch = cust.designation?.toLowerCase().includes(term);
      const idMatch = cust.customerId?.toLowerCase().includes(term);
      const reqMatch = cust.requirement?.toLowerCase().includes(term);
      const interestMatch = cust.interest?.toLowerCase().includes(term);
      const cityMatch = cust.city?.toLowerCase().includes(term);
      const addressMatch = cust.address?.toLowerCase().includes(term);
      const sourceMatch = cust.source?.toLowerCase().includes(term);
      const feedbackMatch = cust.latestFeedback?.toLowerCase().includes(term);
      const phoneMatch =
        cust.phone?.toLowerCase().includes(term) ||
        cust.alternatePhone?.toLowerCase().includes(term) ||
        cust.whatsAppNumber?.toLowerCase().includes(term) ||
        (normTerm && (cust.normalizedPhone?.includes(normTerm) || cust.normalizedAltPhone?.includes(normTerm)));
      const emailMatch = cust.email?.toLowerCase().includes(term);
      return (
        nameMatch ||
        contactMatch ||
        desigMatch ||
        idMatch ||
        reqMatch ||
        interestMatch ||
        cityMatch ||
        addressMatch ||
        sourceMatch ||
        feedbackMatch ||
        phoneMatch ||
        emailMatch
      );
    });
  }

  return results;
}

/**
 * Bulk import customer rows from parsed CSV / Excel
 */
export async function bulkImportCustomers(rows, user, options = {}) {
  const results = {
    total: rows.length,
    success: 0,
    skipped: 0,
    errors: [],
  };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    try {
      await createCustomer(row, user);
      results.success++;
    } catch (e) {
      results.errors.push({ row: i + 1, error: e.message });
      results.skipped++;
    }
  }

  return results;
}
