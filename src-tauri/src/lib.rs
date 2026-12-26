mod bar;
mod bg_remover;
mod commands;
mod converter;
mod launcher;
mod macros;
mod pdf_tools;
mod settings;
mod telemetry;
mod tray;

use tauri::{DragDropEvent, Emitter, Manager, WindowEvent};

use crate::bar::BarFlags;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(BarFlags::default())
        .setup(|app| {
            let handle = app.handle().clone();

            // Restore the saved dock edge before the first layout pass.
            let stored = settings::read_settings(&handle);
            if let Ok(mut edge) = handle.state::<BarFlags>().edge.lock() {
                *edge = bar::normalize_edge(&stored.edge);
            }

            // Copy the bundled background-removal model into the app data folder.
            bg_remover::ensure_bundled_model(&handle);

            // Launcher index (pinned items + Start Menu shortcuts) and telemetry.
            launcher::rebuild(&handle);
            telemetry::spawn(handle.clone());

            // System tray.
            tray::setup(&handle)?;

            // Reliable auto-hide: watch the real cursor position.
            bar::spawn_autohide_watch(handle.clone());

            // Global shortcut: Alt + Space expands or collapses the bar anywhere in Windows.
            {
                use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
                let shortcut_app = handle.clone();
                if let Err(error) = handle.global_shortcut().on_shortcut(
                    "Alt+Space",
                    move |_app, _shortcut, event| {
                        if event.state == ShortcutState::Pressed {
                            bar::toggle_bar(&shortcut_app);
                        }
                    },
                ) {
                    eprintln!("TalonBar: could not register Alt+Space: {error}");
                }
            }

            // Initial dock position (expanded; the frontend reports its real height).
            let _ = bar::apply_size(&handle, bar::EXPANDED_HEIGHT, true);

            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::DragDrop(drag) => match drag {
                DragDropEvent::Enter { paths, .. } => {
                    let _ = window.emit("talon://drag-enter", paths);
                }
                DragDropEvent::Drop { paths, .. } => {
                    let _ = window.emit("talon://files-dropped", paths);
                }
                DragDropEvent::Leave => {
                    let _ = window.emit("talon://drag-leave", ());
                }
                _ => {}
            },
            WindowEvent::Moved(position) => {
                bar::handle_moved(window.app_handle(), *position);
            }
            WindowEvent::CloseRequested { api, .. } => {
                // The tray keeps TalonBar alive; closing hides it instead.
                api.prevent_close();
                let _ = window.hide();
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            settings::load_settings,
            settings::save_settings,
            settings::app_info,
            settings::load_scratchpad,
            settings::save_scratchpad,
            bar::set_bar_size,
            bar::apply_edge,
            bar::start_bar_drag,
            launcher::search_launcher,
            launcher::reindex_launcher,
            commands::open_target,
            commands::get_ip_info,
            commands::check_port,
            commands::kill_pid,
            commands::kill_process,
            commands::system_action,
            commands::copy_image_to_clipboard,
            converter::convert_images,
            converter::images_to_pdf,
            converter::pdf_to_images,
            converter::document_to_pdf,
            pdf_tools::pdf_info,
            pdf_tools::merge_pdfs,
            pdf_tools::extract_pdf_pages,
            bg_remover::bg_model_status,
            bg_remover::download_bg_model,
            bg_remover::remove_background,
            macros::list_macros,
            macros::save_macros,
            macros::run_macro
        ])
        .run(tauri::generate_context!())
        .expect("error while running TalonBar");
}
