ALTER TABLE public.request_events
  DROP CONSTRAINT request_events_action_check;
ALTER TABLE public.request_events
  ADD CONSTRAINT request_events_action_check CHECK (action = ANY (ARRAY[
    'submitted','classified','approved','rejected','requester_corrected','review_started','status_changed',
    'phase_changed','blocked','unblocked','block_reason_changed','assigned','reassigned','unassigned',
    'priority_changed','checklist_added','checklist_updated','checklist_deleted','completed','reopened',
    'archived','restored','bulk_updated','evidence_reserved','evidence_uploaded','test_record_dismissed'
  ]::text[]));