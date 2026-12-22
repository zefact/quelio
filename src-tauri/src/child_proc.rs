//! 外部コマンド (aws・cloud-sql-proxy・mysqldump など) の起動と後始末。
//!
//! OSごとの違いはここに閉じ込める。
//! 外部コマンドは必ず [`command`] から作る (`Command::new` を直接使うと、
//! Windowsで黒い窓が出る)

use std::ffi::OsStr;

use tokio::process::{Child, Command};

/// 外部コマンドを、Windowsで窓を出さない形で用意する。
///
/// Quelio は窓を持たないアプリなので、そのまま起動するとコマンドごとに
/// 新しいコンソールの窓が開く。
/// CREATE_NO_WINDOW なら「見えないコンソール」が付き、子がさらに起動するもの
/// (aws が起動する session-manager-plugin) もそれを受け継ぐので、そちらの窓も出ない。
/// (DETACHED_PROCESS だとコンソール自体が無くなり、孫が自分の窓を開いてしまう)
pub fn command(program: impl AsRef<OsStr>) -> Command {
    #[cfg_attr(not(windows), allow(unused_mut))]
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    cmd.creation_flags(windows_sys::Win32::System::Threading::CREATE_NO_WINDOW);
    cmd
}

/// 起動したコマンドと、そこから起動されたものをまとめて終わらせるための印。
///
/// 親だけを落とすと、aws が起動した session-manager-plugin が残り、転送も続いてしまう。
/// Unixはプロセスグループ、Windowsはジョブオブジェクトでまとめる
pub struct ProcessTree {
    /// 用意できなければ None (親だけを落とす)
    #[cfg(windows)]
    job: Option<job::Job>,
}

impl ProcessTree {
    /// 起動する前に呼ぶ: まとめて落とせる形で起動させる
    pub fn prepare(cmd: &mut Command) {
        // 自分をグループリーダーにする
        #[cfg(unix)]
        cmd.process_group(0);
        #[cfg(not(unix))]
        let _ = cmd;
    }

    /// 起動した直後に呼ぶ
    pub fn attach(child: &Child) -> Self {
        #[cfg(not(windows))]
        let _ = child;
        Self {
            #[cfg(windows)]
            job: child.raw_handle().and_then(job::Job::with_process),
        }
    }

    /// 一族をまとめて終わらせる (何度呼んでもよい)
    pub fn kill(&mut self, child: &mut Child) {
        #[cfg(unix)]
        if let Some(pid) = child.id() {
            // 起動時に自分をグループリーダーにしてあるので、負のPIDで一族に届く
            unsafe {
                libc::kill(-(pid as i32), libc::SIGTERM);
            }
        }
        // ジョブを閉じると、中のプロセスがすべて終わる
        #[cfg(windows)]
        drop(self.job.take());
        let _ = child.start_kill();
    }
}

#[cfg(windows)]
mod job {
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle, RawHandle};

    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };

    /// 閉じると中のプロセスがすべて終わるジョブ。
    ///
    /// 中のプロセスが起動したものも自動で同じジョブに入る。
    /// Quelio が異常終了したときもOSがハンドルを閉じるので、何も残らない
    pub struct Job {
        _handle: OwnedHandle,
    }

    impl Job {
        /// ジョブを作ってプロセスを入れる。できなければ None
        pub fn with_process(process: RawHandle) -> Option<Self> {
            // SAFETY: 渡すポインタはどれも呼び出しの間だけ有効ならよく、
            // 作ったハンドルは OwnedHandle が1度だけ閉じる
            unsafe {
                let raw = CreateJobObjectW(std::ptr::null(), std::ptr::null());
                if raw.is_null() {
                    return None;
                }
                let handle = OwnedHandle::from_raw_handle(raw);
                let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
                info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                let set = SetInformationJobObject(
                    handle.as_raw_handle(),
                    JobObjectExtendedLimitInformation,
                    (&raw const info).cast(),
                    std::mem::size_of_val(&info) as u32,
                );
                if set == 0 || AssignProcessToJobObject(handle.as_raw_handle(), process) == 0 {
                    return None;
                }
                Some(Self { _handle: handle })
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `Command::new` を直接使うと、Windowsで黒い窓が出る (Macでは気づけない)
    #[test]
    fn 外部コマンドは必ずここから起動する() {
        fn walk(dir: &std::path::Path, bad: &mut Vec<String>) {
            for e in std::fs::read_dir(dir).unwrap().flatten() {
                let path = e.path();
                if path.is_dir() {
                    walk(&path, bad);
                } else if path.extension().is_some_and(|x| x == "rs")
                    && path.file_name().is_some_and(|n| n != "child_proc.rs")
                    && std::fs::read_to_string(&path).unwrap().contains("Command::new(")
                {
                    bad.push(path.display().to_string());
                }
            }
        }
        let mut bad = Vec::new();
        walk(&std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src"), &mut bad);
        assert!(bad.is_empty(), "child_proc::command を使ってください: {bad:?}");
    }

    /// 親 (sh) が起動した子 (sleep) も一緒に終わる
    #[cfg(unix)]
    #[tokio::test]
    async fn 起動したコマンドの子もまとめて終わる() {
        use tokio::io::{AsyncBufReadExt, BufReader};

        let mut cmd = command("sh");
        cmd.args(["-c", "sleep 60 & echo $!; wait"])
            .stdout(std::process::Stdio::piped())
            .kill_on_drop(true);
        ProcessTree::prepare(&mut cmd);
        let mut child = cmd.spawn().unwrap();
        let mut tree = ProcessTree::attach(&child);
        let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
        let pid: i32 = lines.next_line().await.unwrap().unwrap().trim().parse().unwrap();
        assert_eq!(unsafe { libc::kill(pid, 0) }, 0, "子が動いている");

        tree.kill(&mut child);
        let _ = child.wait().await;
        for _ in 0..100 {
            if unsafe { libc::kill(pid, 0) } != 0 {
                return;
            }
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
        panic!("子が残っている");
    }
}
