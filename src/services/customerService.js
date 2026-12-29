import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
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
 * Generate clean unique customer ID (e.g. RR-10001)
 */
async function getNextCustomerId() {
  try {
    const snap = await getDocs(collection(db, CUSTOMERS_COLLECTION));
    const nextNum = 10001 + snap.size;
    return `RR-${nextNum}`;
  } catch (e) {
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    return `RR-${Date.now().toString().slice(-4)}${randomSuffix}`;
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
      collection(db, CUSTOMERS_COLLECTION),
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

  // Generate unique customer ID
  let customerId = data.customerId;
  if (!customerId) {
    customerId = await getNextCustomerId();
  }

  const customerDocRef = doc(collection(db, CUSTOMERS_COLLECTION));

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
    assignedTo: data.assignedTo || user?.email || 'Unassigned',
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

  // Direct Firestore Write
  await setDoc(customerDocRef, customerRecord);

  // If initial follow-up date was scheduled, create follow-up task document in Firestore
  if (data.nextFollowUpDate && customerRecord.leadStatus !== 'Do Not Contact') {
    try {
      const followUpRef = doc(collection(db, 'followUps'));
      await setDoc(followUpRef, {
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
    } catch (e) {
      console.warn('Initial follow-up doc creation error:', e);
    }
  }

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
  await updateDoc(customerRef, cleanUpdates);

  // If assignedTo was changed, sync all pending follow-up tasks for this customer
  if (cleanUpdates.assignedTo) {
    try {
      const fQuery = query(
        collection(db, 'followUps'),
        where('customerId', '==', docId),
        where('status', '==', 'Pending')
      );
      const fSnap = await getDocs(fQuery);
      fSnap.docs.forEach(async (fDoc) => {
        await updateDoc(fDoc.ref, {
          assignedTo: cleanUpdates.assignedTo,
          updatedAt: serverTimestamp(),
        });
      });
    } catch (fErr) {
      console.warn('Could not sync follow-up task assignment:', fErr);
    }
  }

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

  await updateDoc(customerRef, updatePayload);

  // Sync all pending follow-up tasks for this customer to the new staff member
  try {
    const fQuery = query(
      collection(db, 'followUps'),
      where('customerId', '==', docId),
      where('status', '==', 'Pending')
    );
    const fSnap = await getDocs(fQuery);
    await Promise.all(
      fSnap.docs.map((fDoc) =>
        updateDoc(fDoc.ref, {
          assignedTo: targetEmail.trim(),
          updatedAt: serverTimestamp(),
        })
      )
    );
  } catch (fErr) {
    console.warn('Could not sync follow-up task assignment during transfer:', fErr);
  }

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
    const q = collection(db, CUSTOMERS_COLLECTION);
    const snap = await getDocs(q);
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
