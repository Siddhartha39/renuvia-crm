import React, { useEffect } from 'react';
import { X } from 'lucide-react';

/**
 * Neumorphic Soft UI Modal
 * Tactile extruded dialog surface on a soft blurred backdrop.
 * Mobile-safe flex layout prevents top header clipping on small screens.
 */
export function Modal({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'max-w-xl',
}) {
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-[#1B2028]/45 backdrop-blur-md overflow-y-auto animate-in fade-in duration-200">
      {/* Backdrop click */}
      <div className="fixed inset-0" onClick={onClose} />

      {/* Modal Card */}
      <div
        className={`relative w-full ${maxWidth} bg-background shadow-neu-flat rounded-[28px] sm:rounded-[32px] p-5 sm:p-8 my-2 sm:my-6 z-10 flex flex-col max-h-[92vh] sm:max-h-[90vh] transition-all`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3 sm:pb-4 mb-4 sm:mb-5 border-b border-muted/20 shrink-0">
          <div className="min-w-0">
            <h2 className="text-xl sm:text-2xl font-display font-bold text-foreground tracking-tight truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs sm:text-sm font-body text-muted mt-0.5 truncate">
                {subtitle}
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            type="button"
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-background shadow-neu-flat-sm hover:shadow-neu-flat-hover active:shadow-neu-pressed-sm flex items-center justify-center text-muted hover:text-accent transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-accent shrink-0"
            title="Close"
          >
            <X className="w-5 h-5 stroke-[2]" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto pr-1 min-h-0">
          {children}
        </div>
      </div>
    </div>
  );
}
