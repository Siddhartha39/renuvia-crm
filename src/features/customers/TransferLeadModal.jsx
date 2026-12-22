import React, { useState, useEffect } from 'react';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { Select, Textarea } from '../../components/ui/Input';
import { transferLead } from '../../services/customerService';
import { getActiveStaffList } from '../../services/staffService';
import { useAuth } from '../../context/AuthContext';
import { ArrowLeftRight, UserCheck } from 'lucide-react';
import { toast } from 'sonner';

/**
 * Neumorphic Soft UI Lead Transfer Modal
 * Allows any active staff member or admin to transfer a lead to another staff member.
 */
export function TransferLeadModal({
  isOpen,
  onClose,
  customer,
  onLeadTransferred,
}) {
  const { user } = useAuth();
  const [staffList, setStaffList] = useState([]);
  const [loadingStaff, setLoadingStaff] = useState(false);
  const [targetEmail, setTargetEmail] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setNote('');
    setTargetEmail('');

    async function loadStaff() {
      setLoadingStaff(true);
      try {
        const list = await getActiveStaffList();
        setStaffList(list);
        // Pre-select first staff member who is not the current assignee
        const defaultTarget = list.find(
          (s) => s.email?.toLowerCase() !== customer?.assignedTo?.toLowerCase()
        );
        if (defaultTarget) {
          setTargetEmail(defaultTarget.email);
        } else if (list.length > 0) {
          setTargetEmail(list[0].email);
        }
      } catch (e) {
        console.warn('Could not load staff list:', e);
      } finally {
        setLoadingStaff(false);
      }
    }

    loadStaff();
  }, [isOpen, customer]);

  if (!customer) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!targetEmail) {
      toast.error('Please select a staff member to transfer this lead to.');
      return;
    }

    const selectedStaff = staffList.find((s) => s.email === targetEmail);
    setSubmitting(true);
    try {
      await transferLead(
        customer.id,
        {
          targetEmail,
          targetName: selectedStaff?.displayName || targetEmail.split('@')[0],
          note,
        },
        user
      );
      toast.success(
        `Lead "${customer.fullName}" transferred to ${selectedStaff?.displayName || targetEmail}!`
      );
      if (onLeadTransferred) onLeadTransferred();
      onClose();
    } catch (err) {
      toast.error('Failed to transfer lead: ' + err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Transfer Lead to Staff"
      subtitle={`Reassign ${customer.fullName} (${customer.customerId || 'RR-CLIENT'})`}
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Current Assignment Snapshot */}
        <div className="p-4 bg-background shadow-neu-pressed-sm rounded-2xl text-xs font-body space-y-1.5">
          <div className="flex justify-between">
            <span className="text-muted">Lead / Client:</span>
            <strong className="text-foreground">{customer.fullName}</strong>
          </div>
          <div className="flex justify-between">
            <span className="text-muted">Currently Assigned To:</span>
            <span className="font-mono font-bold text-accent">
              {customer.assignedTo || 'Unassigned'}
            </span>
          </div>
        </div>

        {/* Target Staff Selector */}
        {loadingStaff ? (
          <div className="p-4 text-xs text-muted text-center">Loading active staff members...</div>
        ) : staffList.length === 0 ? (
          <div className="p-4 rounded-2xl shadow-neu-pressed-sm text-xs text-amber-700">
            No active staff members found. Add staff members in <strong>Settings</strong> first.
          </div>
        ) : (
          <Select
            label="Transfer To Staff Member"
            value={targetEmail}
            onChange={(e) => setTargetEmail(e.target.value)}
            options={staffList.map((s) => ({
              value: s.email,
              label: `${s.displayName || s.email} (${s.email}) — ${
                s.role === 'admin' ? 'Admin' : 'Staff'
              }${s.email === customer.assignedTo ? ' [Current]' : ''}`,
            }))}
          />
        )}

        <Textarea
          label="Transfer Note (Optional)"
          rows={2}
          placeholder="e.g. Client requested regional account manager, or follow-up handed over..."
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />

        <div className="p-3 bg-background shadow-neu-pressed-sm rounded-2xl text-[11px] font-body text-muted flex items-center gap-2">
          <UserCheck className="w-4 h-4 text-accent shrink-0" />
          <span>All pending follow-up tasks for this lead will also be reassigned automatically.</span>
        </div>

        <div className="flex justify-end gap-3 pt-3 border-t border-muted/20">
          <Button variant="muted" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            icon={ArrowLeftRight}
            disabled={submitting || !targetEmail || staffList.length === 0}
          >
            {submitting ? 'Transferring...' : 'Confirm Lead Transfer'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
