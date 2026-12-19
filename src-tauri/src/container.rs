pub struct ServerContainer {
    #[cfg(target_os = "windows")]
    job_handle: isize,
    #[cfg(not(target_os = "windows"))]
    pid: u32,
}

#[cfg(target_os = "windows")]
unsafe impl Send for ServerContainer {}
#[cfg(target_os = "windows")]
unsafe impl Sync for ServerContainer {}

#[cfg(target_os = "windows")]
impl Drop for ServerContainer {
    fn drop(&mut self) {
        extern "system" {
            fn CloseHandle(hObject: isize) -> i32;
        }
        if self.job_handle != 0 {
            unsafe {
                CloseHandle(self.job_handle);
            }
        }
    }
}

#[cfg(target_os = "windows")]
pub fn attach_server_container(pid: u32, cpu_threads: u32) -> Option<ServerContainer> {
    use std::ffi::c_void;
    use std::mem::{size_of, zeroed};
    use std::ptr::null;

    const PROCESS_TERMINATE: u32 = 0x0001;
    const PROCESS_SET_INFORMATION: u32 = 0x0200;
    const PROCESS_SET_QUOTA: u32 = 0x0100;
    const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS: i32 = 9;
    const JOB_OBJECT_CPU_RATE_CONTROL_INFORMATION_CLASS: i32 = 15;
    const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x0000_2000;
    const JOB_OBJECT_CPU_RATE_CONTROL_ENABLE: u32 = 0x1;
    const JOB_OBJECT_CPU_RATE_CONTROL_HARD_CAP: u32 = 0x4;

    #[repr(C)]
    struct IoCounters {
        read_operation_count: u64,
        write_operation_count: u64,
        other_operation_count: u64,
        read_transfer_count: u64,
        write_transfer_count: u64,
        other_transfer_count: u64,
    }

    #[repr(C)]
    struct JobObjectBasicLimitInformation {
        per_process_user_time_limit: i64,
        per_job_user_time_limit: i64,
        limit_flags: u32,
        minimum_working_set_size: usize,
        maximum_working_set_size: usize,
        active_process_limit: u32,
        affinity: usize,
        priority_class: u32,
        scheduling_class: u32,
    }

    #[repr(C)]
    struct JobObjectExtendedLimitInformation {
        basic_limit_information: JobObjectBasicLimitInformation,
        io_info: IoCounters,
        process_memory_limit: usize,
        job_memory_limit: usize,
        peak_process_memory_used: usize,
        peak_job_memory_used: usize,
    }

    #[repr(C)]
    struct JobObjectCpuRateControlInformation {
        control_flags: u32,
        cpu_rate: u32,
    }

    extern "system" {
        fn CreateJobObjectW(lpJobAttributes: *const c_void, lpName: *const u16) -> isize;
        fn OpenProcess(dwDesiredAccess: u32, bInheritHandle: i32, dwProcessId: u32) -> isize;
        fn AssignProcessToJobObject(hJob: isize, hProcess: isize) -> i32;
        fn SetInformationJobObject(
            hJob: isize,
            JobObjectInformationClass: i32,
            lpJobObjectInformation: *const c_void,
            cbJobObjectInformationLength: u32,
        ) -> i32;
        fn SetProcessAffinityMask(hProcess: isize, dwProcessAffinityMask: usize) -> i32;
        fn CloseHandle(hObject: isize) -> i32;
    }

    let job = unsafe { CreateJobObjectW(null(), null()) };
    if job == 0 {
        return None;
    }

    let mut ext: JobObjectExtendedLimitInformation = unsafe { zeroed() };
    ext.basic_limit_information.limit_flags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    unsafe {
        SetInformationJobObject(
            job,
            JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS,
            &ext as *const _ as *const c_void,
            size_of::<JobObjectExtendedLimitInformation>() as u32,
        );
    }

    let total_cpus = std::thread::available_parallelism()
        .map(|n| n.get() as u32)
        .unwrap_or(8)
        .max(1);
    let cpu_rate = ((cpu_threads.max(1) * 10000) / total_cpus).clamp(500, 10000);
    let cpu_info = JobObjectCpuRateControlInformation {
        control_flags: JOB_OBJECT_CPU_RATE_CONTROL_ENABLE | JOB_OBJECT_CPU_RATE_CONTROL_HARD_CAP,
        cpu_rate,
    };
    unsafe {
        SetInformationJobObject(
            job,
            JOB_OBJECT_CPU_RATE_CONTROL_INFORMATION_CLASS,
            &cpu_info as *const _ as *const c_void,
            size_of::<JobObjectCpuRateControlInformation>() as u32,
        );
    }

    let proc_handle = unsafe {
        OpenProcess(
            PROCESS_SET_QUOTA | PROCESS_TERMINATE | PROCESS_SET_INFORMATION,
            0,
            pid,
        )
    };
    if proc_handle == 0 {
        unsafe { CloseHandle(job) };
        return None;
    }

    let assigned = unsafe { AssignProcessToJobObject(job, proc_handle) };
    if cpu_threads < total_cpus {
        let shift = cpu_threads.clamp(1, 63);
        let mask = (1usize << shift) - 1;
        unsafe {
            SetProcessAffinityMask(proc_handle, mask);
        }
    }
    unsafe { CloseHandle(proc_handle) };

    if assigned == 0 {
        unsafe { CloseHandle(job) };
        return None;
    }

    Some(ServerContainer { job_handle: job })
}

#[cfg(not(target_os = "windows"))]
impl Drop for ServerContainer {
    fn drop(&mut self) {
        if self.pid > 0 {
            let _ = std::process::Command::new("kill")
                .args(["-TERM", &self.pid.to_string()])
                .output();
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn attach_server_container(pid: u32, cpu_threads: u32) -> Option<ServerContainer> {
    #[cfg(target_os = "linux")]
    {
        let total_cpus = std::thread::available_parallelism()
            .map(|n| n.get() as u32)
            .unwrap_or(8)
            .max(1);
        if cpu_threads < total_cpus {
            let last_core = cpu_threads.max(1).saturating_sub(1);
            let range = format!("0-{last_core}");
            let _ = std::process::Command::new("taskset")
                .args(["-pc", &range, &pid.to_string()])
                .output();
        }
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = cpu_threads;
    }
    Some(ServerContainer { pid })
}

pub struct RamReservation {
    #[cfg(target_os = "windows")]
    ptr: *mut std::ffi::c_void,
    #[cfg(target_os = "windows")]
    size_bytes: usize,
    #[cfg(not(target_os = "windows"))]
    buf: Vec<u8>,
    current_mb: u32,
}

#[cfg(target_os = "windows")]
unsafe impl Send for RamReservation {}
#[cfg(target_os = "windows")]
unsafe impl Sync for RamReservation {}

impl RamReservation {
    pub fn new(target_mb: u32) -> Self {
        let mut res = Self {
            #[cfg(target_os = "windows")]
            ptr: std::ptr::null_mut(),
            #[cfg(target_os = "windows")]
            size_bytes: 0,
            #[cfg(not(target_os = "windows"))]
            buf: Vec::new(),
            current_mb: 0,
        };
        res.set_mb(target_mb);
        res
    }

    #[cfg(target_os = "windows")]
    pub fn set_mb(&mut self, target_mb: u32) {
        use std::ffi::c_void;
        const MEM_COMMIT: u32 = 0x1000;
        const MEM_RESERVE: u32 = 0x2000;
        const MEM_RELEASE: u32 = 0x8000;
        const PAGE_READWRITE: u32 = 0x04;

        extern "system" {
            fn VirtualAlloc(
                lpAddress: *mut c_void,
                dwSize: usize,
                flAllocationType: u32,
                flProtect: u32,
            ) -> *mut c_void;
            fn VirtualFree(lpAddress: *mut c_void, dwSize: usize, dwFreeType: u32) -> i32;
        }

        if target_mb == self.current_mb {
            return;
        }

        if !self.ptr.is_null() {
            unsafe {
                VirtualFree(self.ptr, 0, MEM_RELEASE);
            }
            self.ptr = std::ptr::null_mut();
            self.size_bytes = 0;
            self.current_mb = 0;
        }

        if target_mb == 0 {
            return;
        }

        let bytes = (target_mb as usize).saturating_mul(1024 * 1024);
        let p = unsafe { VirtualAlloc(std::ptr::null_mut(), bytes, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE) };
        if !p.is_null() {
            let slice = unsafe { std::slice::from_raw_parts_mut(p as *mut u8, bytes) };
            for i in (0..bytes).step_by(4096) {
                slice[i] = 1;
            }
            self.ptr = p;
            self.size_bytes = bytes;
            self.current_mb = target_mb;
        }
    }

    #[cfg(not(target_os = "windows"))]
    pub fn set_mb(&mut self, target_mb: u32) {
        if target_mb == self.current_mb {
            return;
        }
        self.buf.clear();
        self.buf.shrink_to_fit();
        self.current_mb = 0;
        if target_mb == 0 {
            return;
        }
        let bytes = (target_mb as usize).saturating_mul(1024 * 1024);
        let mut v = Vec::new();
        if v.try_reserve_exact(bytes).is_ok() {
            v.resize(bytes, 0);
            for i in (0..bytes).step_by(4096) {
                v[i] = 1;
            }
            self.buf = v;
            self.current_mb = target_mb;
        }
    }
}

#[cfg(target_os = "windows")]
impl Drop for RamReservation {
    fn drop(&mut self) {
        self.set_mb(0);
    }
}
