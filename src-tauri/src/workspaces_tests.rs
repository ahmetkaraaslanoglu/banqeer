use super::*;

#[test]
fn default_registry_points_at_the_original_database() {
    let registry = Registry::new_default("t");
    let default = registry.default_entry();
    assert!(default.is_default());
    assert_eq!(default.file, DB_FILE_NAME);
    assert_eq!(default.name, DEFAULT_NAME);
    assert_eq!(registry.active().id, default.id);
}

#[test]
fn names_are_required_short_and_unique() {
    let mut registry = Registry::new_default("t");
    let work = registry.add("  Work ", "t").unwrap();
    assert_eq!(work.name, "Work");
    assert_eq!(work.file, format!("workspaces/{}.db", work.id));
    for bad in ["", "   ", "work", "DEFAULT"] {
        let error = registry.add(bad, "t").unwrap_err();
        assert_eq!(error.code, ErrorCode::Validation);
    }
    let long = "x".repeat(MAX_NAME_CHARS + 1);
    assert_eq!(
        registry.add(&long, "t").unwrap_err().code,
        ErrorCode::Validation
    );
    // A workspace may keep its own name in another case.
    registry.rename(&work.id, "WORK").unwrap();
    assert_eq!(registry.find(&work.id).unwrap().name, "WORK");
    assert_eq!(
        registry.rename("missing", "x").unwrap_err().code,
        ErrorCode::NotFound
    );
}

#[test]
fn default_and_active_workspaces_cannot_be_removed() {
    let mut registry = Registry::new_default("t");
    let default_id = registry.default_entry().id.clone();
    let work = registry.add("Work", "t").unwrap();
    assert_eq!(
        registry.remove(&default_id).unwrap_err().code,
        ErrorCode::Validation
    );
    registry.active_id = work.id.clone();
    assert_eq!(
        registry.remove(&work.id).unwrap_err().code,
        ErrorCode::Validation
    );
    registry.active_id = default_id;
    assert_eq!(registry.remove(&work.id).unwrap(), work);
    assert_eq!(registry.workspaces.len(), 1);
}

#[test]
fn saves_and_loads_the_registry() {
    let dir = tempfile::tempdir().unwrap();
    assert_eq!(load(dir.path()).unwrap(), None);
    let mut registry = Registry::new_default("t");
    registry.add("Work", "t").unwrap();
    save(dir.path(), &registry).unwrap();
    assert_eq!(load(dir.path()).unwrap(), Some(registry));
    assert!(!dir.path().join(format!("{REGISTRY_FILE}.tmp")).exists());

    std::fs::write(registry_path(dir.path()), b"{ broken").unwrap();
    assert_eq!(load(dir.path()).unwrap_err().code, ErrorCode::Parse);
    std::fs::write(
        registry_path(dir.path()),
        br#"{ "version": 1, "activeId": "x", "workspaces": [] }"#,
    )
    .unwrap();
    assert_eq!(load(dir.path()).unwrap_err().code, ErrorCode::Parse);
}

#[test]
fn deletes_a_database_with_its_side_files() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("w.db");
    for name in ["w.db", "w.db-wal", "w.db-shm"] {
        std::fs::write(dir.path().join(name), b"x").unwrap();
    }
    delete_files(&path).unwrap();
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
    // Missing files are fine.
    delete_files(&path).unwrap();
}
