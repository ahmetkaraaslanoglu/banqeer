//! `executionId` → `AbortHandle` registry (`system-overview.md` section 4).
//! The std mutex is never held across an `.await`.

use std::collections::HashMap;
use std::sync::Mutex;

use tokio::task::AbortHandle;

#[derive(Default)]
struct Slot {
    handle: Option<AbortHandle>,
    /// Cancel arrived before the task was attached.
    cancelled: bool,
}

/// In-flight executions.
#[derive(Default)]
pub struct Executions {
    slots: Mutex<HashMap<String, Slot>>,
}

impl Executions {
    pub fn new() -> Self {
        Self::default()
    }

    /// Reserves `id`; `false` when it is already in flight.
    pub fn reserve(&self, id: &str) -> bool {
        let Ok(mut slots) = self.slots.lock() else {
            return false;
        };
        if slots.contains_key(id) {
            return false;
        }
        slots.insert(id.to_owned(), Slot::default());
        true
    }

    /// Attaches the task of a reserved id. A cancel that arrived in between
    /// aborts it at once.
    pub fn attach(&self, id: &str, handle: AbortHandle) {
        let Ok(mut slots) = self.slots.lock() else {
            handle.abort();
            return;
        };
        match slots.get_mut(id) {
            Some(slot) if slot.cancelled => handle.abort(),
            Some(slot) => slot.handle = Some(handle),
            None => handle.abort(),
        }
    }

    /// Aborts the execution; `false` when the id is unknown or finished.
    pub fn cancel(&self, id: &str) -> bool {
        let Ok(mut slots) = self.slots.lock() else {
            return false;
        };
        match slots.get_mut(id) {
            Some(slot) => {
                slot.cancelled = true;
                if let Some(handle) = &slot.handle {
                    handle.abort();
                }
                true
            }
            None => false,
        }
    }

    /// Forgets the id (the task ended or its caller went away).
    pub fn remove(&self, id: &str) -> Option<AbortHandle> {
        self.slots
            .lock()
            .ok()?
            .remove(id)
            .and_then(|slot| slot.handle)
    }

    /// Aborts every execution in flight (before switching workspaces).
    pub fn cancel_all(&self) {
        let Ok(mut slots) = self.slots.lock() else {
            return;
        };
        for slot in slots.values_mut() {
            slot.cancelled = true;
            if let Some(handle) = &slot.handle {
                handle.abort();
            }
        }
    }

    pub fn len(&self) -> usize {
        self.slots.lock().map(|slots| slots.len()).unwrap_or(0)
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    fn pending_task() -> tokio::task::JoinHandle<()> {
        tokio::spawn(async { tokio::time::sleep(Duration::from_secs(60)).await })
    }

    #[tokio::test]
    async fn reserve_rejects_ids_in_flight() {
        let executions = Executions::new();
        assert!(executions.reserve("a"));
        assert!(!executions.reserve("a"));
        executions.remove("a");
        assert!(executions.reserve("a"));
    }

    #[tokio::test]
    async fn cancel_aborts_the_attached_task() {
        let executions = Executions::new();
        executions.reserve("a");
        let task = pending_task();
        executions.attach("a", task.abort_handle());
        assert!(executions.cancel("a"));
        assert!(task.await.unwrap_err().is_cancelled());
    }

    #[tokio::test]
    async fn cancel_before_attach_aborts_on_attach() {
        let executions = Executions::new();
        executions.reserve("a");
        assert!(executions.cancel("a"));
        let task = pending_task();
        executions.attach("a", task.abort_handle());
        assert!(task.await.unwrap_err().is_cancelled());
    }

    #[tokio::test]
    async fn cancel_of_unknown_ids_is_a_no_op() {
        let executions = Executions::new();
        assert!(!executions.cancel("missing"));
        assert!(executions.is_empty());
    }
}
