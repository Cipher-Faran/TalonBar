use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use sysinfo::{Networks, System};
use tauri::{AppHandle, Emitter};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Telemetry {
    /// Percent, 0..100
    pub cpu: f32,
    pub ram_used_mb: f32,
    pub ram_total_mb: f32,
    /// Kilobytes per second
    pub down_kbps: f32,
    pub up_kbps: f32,
}

/// Read CPU usage the same way Task Manager does on Windows.
/// Task Manager uses the `% Processor Utility` counter, which includes turbo
/// speed. sysinfo uses `% Idle Time`, so its number can look much lower.
#[cfg(target_os = "windows")]
mod win_cpu {
    use std::mem::MaybeUninit;

    use windows::core::PCWSTR;
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Performance::{
        PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData,
        PdhGetFormattedCounterValue, PdhOpenQueryW, PDH_FMT_COUNTERVALUE, PDH_FMT_DOUBLE,
        PDH_HCOUNTER, PDH_HQUERY,
    };

    pub struct CpuSampler {
        query: PDH_HQUERY,
        counter: PDH_HCOUNTER,
        ok: bool,
    }

    impl CpuSampler {
        pub fn new() -> Self {
            unsafe {
                let mut query = PDH_HQUERY(std::ptr::null_mut());
                if PdhOpenQueryW(PCWSTR::null(), 0, &mut query) != ERROR_SUCCESS.0 {
                    return Self {
                        query,
                        counter: PDH_HCOUNTER(std::ptr::null_mut()),
                        ok: false,
                    };
                }
                let mut counter = PDH_HCOUNTER(std::ptr::null_mut());
                let path: Vec<u16> =
                    "\\Processor Information(_Total)\\% Processor Utility\0"
                        .encode_utf16()
                        .collect();
                if PdhAddEnglishCounterW(query, PCWSTR(path.as_ptr()), 0, &mut counter)
                    != ERROR_SUCCESS.0
                {
                    let _ = PdhCloseQuery(query);
                    return Self {
                        query,
                        counter,
                        ok: false,
                    };
                }
                let _ = PdhCollectQueryData(query);
                Self {
                    query,
                    counter,
                    ok: true,
                }
            }
        }

        /// Percent, 0..100. Returns None when the counter is not available.
        pub fn sample(&mut self) -> Option<f32> {
            if !self.ok {
                return None;
            }
            unsafe {
                if PdhCollectQueryData(self.query) != ERROR_SUCCESS.0 {
                    return None;
                }
                let mut value = MaybeUninit::<PDH_FMT_COUNTERVALUE>::zeroed();
                if PdhGetFormattedCounterValue(
                    self.counter,
                    PDH_FMT_DOUBLE,
                    None,
                    value.as_mut_ptr(),
                ) != ERROR_SUCCESS.0
                {
                    return None;
                }
                let value = value.assume_init();
                let raw = value.Anonymous.doubleValue;
                if raw.is_finite() {
                    Some((raw as f32).clamp(0.0, 100.0))
                } else {
                    None
                }
            }
        }
    }

    impl Drop for CpuSampler {
        fn drop(&mut self) {
            if self.ok {
                unsafe {
                    let _ = PdhCloseQuery(self.query);
                }
            }
        }
    }
}

/// Pushes compact CPU / RAM / network telemetry to the frontend every 2 seconds.
pub fn spawn(app: AppHandle) {
    thread::spawn(move || {
        let mut sys = System::new();
        sys.refresh_cpu_usage();
        sys.refresh_memory();
        #[cfg(target_os = "windows")]
        let mut win_sampler = win_cpu::CpuSampler::new();
        let mut networks = Networks::new_with_refreshed_list();
        let mut last = Instant::now();

        // Give the CPU and network counters a moment to collect their first sample.
        thread::sleep(Duration::from_millis(700));

        loop {
            #[cfg(not(target_os = "windows"))]
            sys.refresh_cpu_usage();
            sys.refresh_memory();
            networks.refresh();

            #[cfg(target_os = "windows")]
            let cpu = win_sampler
                .sample()
                .unwrap_or_else(|| sys.global_cpu_usage());
            #[cfg(not(target_os = "windows"))]
            let cpu = sys.global_cpu_usage();

            let elapsed = last.elapsed().as_secs_f32().max(0.2);
            last = Instant::now();

            let mut received: u64 = 0;
            let mut transmitted: u64 = 0;
            for (name, data) in networks.iter() {
                if name.to_lowercase().contains("loopback") {
                    continue;
                }
                received = received.saturating_add(data.received());
                transmitted = transmitted.saturating_add(data.transmitted());
            }

            let payload = Telemetry {
                cpu,
                ram_used_mb: sys.used_memory() as f32 / (1024.0 * 1024.0),
                ram_total_mb: sys.total_memory() as f32 / (1024.0 * 1024.0),
                down_kbps: received as f32 / 1024.0 / elapsed,
                up_kbps: transmitted as f32 / 1024.0 / elapsed,
            };
            let _ = app.emit("talon://telemetry", payload);
            thread::sleep(Duration::from_millis(2000));
        }
    });
}
