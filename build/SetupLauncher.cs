using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Windows.Forms;

class SetupLauncher : Form
{
    private TextBox txtDir;
    private Button btnBrowse;
    private CheckBox chkShortcut;
    private CheckBox chkLaunch;
    private Button btnInstall;
    private Label lblStatus;
    private ProgressBar progress;

    public SetupLauncher()
    {
        this.Text = "ProjectSpecTool 项目规范助手 - 安装程序";
        this.ClientSize = new Size(520, 265);
        this.FormBorderStyle = FormBorderStyle.FixedDialog;
        this.MaximizeBox = false;
        this.StartPosition = FormStartPosition.CenterScreen;
        this.Font = new Font("Microsoft YaHei UI", 9.5f);
        this.BackColor = Color.FromArgb(248, 250, 252);

        try
        {
            this.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        }
        catch { }

        Label lblTitle = new Label();
        lblTitle.Text = "视频后期项目规范助手（Desktop + AE + C4D）";
        lblTitle.Font = new Font("Microsoft YaHei UI", 12f, FontStyle.Bold);
        lblTitle.ForeColor = Color.FromArgb(15, 23, 42);
        lblTitle.Location = new Point(20, 18);
        lblTitle.AutoSize = true;
        this.Controls.Add(lblTitle);

        Label lblSub = new Label();
        lblSub.Text = "安装后将自动扫描本机 AE / C4D 版本并部署插件（不覆盖已有个人配置）。";
        lblSub.ForeColor = Color.FromArgb(71, 85, 105);
        lblSub.Location = new Point(20, 46);
        lblSub.AutoSize = true;
        this.Controls.Add(lblSub);

        Label lblDir = new Label();
        lblDir.Text = "安装目录（建议固定在非系统盘）：";
        lblDir.Location = new Point(20, 82);
        lblDir.AutoSize = true;
        this.Controls.Add(lblDir);

        txtDir = new TextBox();
        txtDir.Text = GetDefaultInstallDir();
        txtDir.Location = new Point(20, 106);
        txtDir.Size = new Size(392, 26);
        this.Controls.Add(txtDir);

        btnBrowse = new Button();
        btnBrowse.Text = "浏览...";
        btnBrowse.Location = new Point(420, 105);
        btnBrowse.Size = new Size(80, 28);
        btnBrowse.Click += delegate {
            using (FolderBrowserDialog fbd = new FolderBrowserDialog())
            {
                fbd.Description = "选择 ProjectSpecTool 安装目录";
                if (Directory.Exists(txtDir.Text)) fbd.SelectedPath = txtDir.Text;
                if (fbd.ShowDialog() == DialogResult.OK)
                {
                    string sel = fbd.SelectedPath.TrimEnd('\\');
                    if (!sel.EndsWith("ProjectSpecTool", StringComparison.OrdinalIgnoreCase))
                    {
                        sel = Path.Combine(sel, "ProjectSpecTool");
                    }
                    txtDir.Text = sel;
                }
            }
        };
        this.Controls.Add(btnBrowse);

        chkShortcut = new CheckBox();
        chkShortcut.Text = "在桌面创建《项目规范助手》快捷方式";
        chkShortcut.Checked = true;
        chkShortcut.Location = new Point(20, 146);
        chkShortcut.AutoSize = true;
        this.Controls.Add(chkShortcut);

        chkLaunch = new CheckBox();
        chkLaunch.Text = "安装完成后立即打开《项目规范助手》";
        chkLaunch.Checked = true;
        chkLaunch.Location = new Point(20, 172);
        chkLaunch.AutoSize = true;
        this.Controls.Add(chkLaunch);

        progress = new ProgressBar();
        progress.Location = new Point(20, 206);
        progress.Size = new Size(340, 18);
        progress.Style = ProgressBarStyle.Continuous;
        this.Controls.Add(progress);

        lblStatus = new Label();
        lblStatus.Text = "准备就绪";
        lblStatus.ForeColor = Color.FromArgb(71, 85, 105);
        lblStatus.Location = new Point(20, 230);
        lblStatus.Size = new Size(340, 22);
        this.Controls.Add(lblStatus);

        btnInstall = new Button();
        btnInstall.Text = "一键安装";
        btnInstall.BackColor = Color.FromArgb(22, 163, 74);
        btnInstall.ForeColor = Color.White;
        btnInstall.FlatStyle = FlatStyle.Flat;
        btnInstall.FlatAppearance.BorderSize = 0;
        btnInstall.Font = new Font("Microsoft YaHei UI", 10f, FontStyle.Bold);
        btnInstall.Location = new Point(380, 204);
        btnInstall.Size = new Size(120, 42);
        btnInstall.Click += delegate { RunInteractiveInstall(); };
        this.Controls.Add(btnInstall);
    }

    private static string GetDefaultInstallDir()
    {
        try
        {
            DriveInfo dDrive = new DriveInfo("D");
            if (dDrive.IsReady && dDrive.DriveType == DriveType.Fixed)
            {
                return @"D:\Tools\ProjectSpecTool";
            }
        }
        catch { }
        return @"C:\Tools\ProjectSpecTool";
    }

    private void RunInteractiveInstall()
    {
        string targetDir = (txtDir.Text ?? "").Trim();
        if (string.IsNullOrEmpty(targetDir))
        {
            MessageBox.Show("请填写有效的安装目录。", "提示", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }

        btnInstall.Enabled = false;
        btnBrowse.Enabled = false;
        txtDir.Enabled = false;
        progress.Value = 20;
        lblStatus.Text = "正在解压程序文件...";
        Application.DoEvents();

        try
        {
            ExtractPayload(targetDir);
            progress.Value = 65;
            lblStatus.Text = "正在自动扫描并部署 AE / C4D 插件...";
            Application.DoEvents();

            RunPostInstall(targetDir, !chkShortcut.Checked, true);
            progress.Value = 100;
            lblStatus.Text = "安装完成！";

            if (chkLaunch.Checked)
            {
                string exe = Path.Combine(targetDir, "项目规范助手.exe");
                if (File.Exists(exe))
                {
                    ProcessStartInfo psi = new ProcessStartInfo(exe);
                    psi.WorkingDirectory = targetDir;
                    Process.Start(psi);
                }
            }

            MessageBox.Show(
                "安装与插件部署已完成！\n\n安装位置：" + targetDir + "\n\n首次使用 AE 面板请确认在 AE 首选项中已勾选：\n【脚本和表达式 -> 允许脚本写入文件和访问网络】。",
                "安装成功",
                MessageBoxButtons.OK,
                MessageBoxIcon.Information
            );
            this.Close();
        }
        catch (Exception ex)
        {
            progress.Value = 0;
            lblStatus.Text = "安装出错";
            btnInstall.Enabled = true;
            btnBrowse.Enabled = true;
            txtDir.Enabled = true;
            MessageBox.Show("安装失败：" + ex.Message, "错误", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    public static void ExtractPayload(string targetDir)
    {
        Directory.CreateDirectory(targetDir);
        Assembly asm = Assembly.GetExecutingAssembly();
        string resName = "ProjectSpecTool.payload.zip";
        using (Stream stream = asm.GetManifestResourceStream(resName))
        {
            if (stream == null)
            {
                throw new InvalidOperationException("安装包缺少内置资源：" + resName);
            }
            using (ZipArchive archive = new ZipArchive(stream, ZipArchiveMode.Read, false, Encoding.UTF8))
            {
                string normRoot = Path.GetFullPath(targetDir).TrimEnd('\\') + "\\";
                foreach (ZipArchiveEntry entry in archive.Entries)
                {
                    string rel = entry.FullName.Replace('/', '\\').TrimStart('\\');
                    if (string.IsNullOrEmpty(rel)) continue;
                    string destPath = Path.GetFullPath(Path.Combine(targetDir, rel));
                    if (!destPath.StartsWith(normRoot, StringComparison.OrdinalIgnoreCase)) continue;

                    if (rel.EndsWith("\\"))
                    {
                        Directory.CreateDirectory(destPath);
                        continue;
                    }

                    // Preserve existing user config.json & customized rules.json on upgrade
                    if ((string.Equals(rel, "config.json", StringComparison.OrdinalIgnoreCase) ||
                         string.Equals(rel, "rules.json", StringComparison.OrdinalIgnoreCase)) &&
                        File.Exists(destPath))
                    {
                        continue;
                    }

                    string parent = Path.GetDirectoryName(destPath);
                    if (!string.IsNullOrEmpty(parent)) Directory.CreateDirectory(parent);
                    using (Stream entryStream = entry.Open())
                    using (FileStream fs = new FileStream(destPath, FileMode.Create, FileAccess.Write))
                    {
                        entryStream.CopyTo(fs);
                    }
                }
            }
        }
    }

    public static void RunPostInstall(string targetDir, bool skipShortcut, bool allowElevate)
    {
        string installPs1 = Path.Combine(targetDir, "install.ps1");
        if (!File.Exists(installPs1)) return;

        StringBuilder args = new StringBuilder();
        args.Append("-NoProfile -ExecutionPolicy Bypass -File \"").Append(installPs1).Append("\" -NoPause -ToolRoot \"").Append(targetDir).Append("\"");
        if (skipShortcut) args.Append(" -SkipShortcut");
        if (!allowElevate) args.Append(" -NoElevate");

        ProcessStartInfo psi = new ProcessStartInfo("powershell.exe", args.ToString());
        psi.WorkingDirectory = targetDir;
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        Process proc = Process.Start(psi);
        proc.WaitForExit();
    }

    [STAThread]
    static void Main(string[] args)
    {
        bool silent = false;
        string silentDir = "";
        bool skipShortcut = false;
        bool noElevate = false;
        foreach (string a in args)
        {
            if (a.Equals("/silent", StringComparison.OrdinalIgnoreCase) || a.Equals("--silent", StringComparison.OrdinalIgnoreCase)) silent = true;
            else if (a.StartsWith("/dir=", StringComparison.OrdinalIgnoreCase)) silentDir = a.Substring(5).Trim('"');
            else if (a.StartsWith("--dir=", StringComparison.OrdinalIgnoreCase)) silentDir = a.Substring(6).Trim('"');
            else if (a.Equals("/skip-shortcut", StringComparison.OrdinalIgnoreCase) || a.Equals("--skip-shortcut", StringComparison.OrdinalIgnoreCase)) skipShortcut = true;
            else if (a.Equals("/no-elevate", StringComparison.OrdinalIgnoreCase) || a.Equals("--no-elevate", StringComparison.OrdinalIgnoreCase)) noElevate = true;
        }

        if (silent)
        {
            string dir = string.IsNullOrEmpty(silentDir) ? GetDefaultInstallDir() : silentDir;
            ExtractPayload(dir);
            RunPostInstall(dir, skipShortcut, !noElevate);
            return;
        }

        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new SetupLauncher());
    }
}
