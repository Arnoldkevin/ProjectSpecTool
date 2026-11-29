using System;
using System.Collections.Generic;
using System.IO;
using System.Management.Automation;
using System.Management.Automation.Runspaces;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

class Launcher
{
    [DllImport("user32.dll")]
    private static extern bool SetProcessDPIAware();

    [DllImport("shell32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern void SetCurrentProcessExplicitAppUserModelID(string appId);

    [STAThread]
    static void Main(string[] args)
    {
        try { SetProcessDPIAware(); } catch { }
        try { SetCurrentProcessExplicitAppUserModelID("ChenKaiwen.ProjectSpecTool"); } catch { }

        string baseDir = AppDomain.CurrentDomain.BaseDirectory;
        string script = Path.Combine(baseDir, "ProjectSpecTool.ps1");
        if (!File.Exists(script))
        {
            MessageBox.Show("找不到主程序脚本：\n" + script, "项目规范助手", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }

        Environment.CurrentDirectory = baseDir;

        try
        {
            InitialSessionState iss = InitialSessionState.CreateDefault();
            using (Runspace runspace = RunspaceFactory.CreateRunspace(iss))
            {
                runspace.ApartmentState = ApartmentState.STA;
                runspace.ThreadOptions = PSThreadOptions.UseCurrentThread;
                runspace.Open();

                using (PowerShell ps = PowerShell.Create())
                {
                    ps.Runspace = runspace;
                    try
                    {
                        ps.AddCommand("Set-ExecutionPolicy")
                          .AddParameter("Scope", "Process")
                          .AddParameter("ExecutionPolicy", "Bypass")
                          .AddParameter("Force", true)
                          .Invoke();
                    }
                    catch { }
                    ps.Commands.Clear();

                    ps.AddCommand(script);
                    int startTab;
                    for (int i = 0; i < args.Length; i++)
                    {
                        string a = args[i];
                        if (string.Equals(a, "-StartTab", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length && int.TryParse(args[i + 1], out startTab))
                        {
                            ps.AddParameter("StartTab", startTab);
                            i++;
                        }
                        else if (string.Equals(a, "-VerifyOnly", StringComparison.OrdinalIgnoreCase))
                        {
                            ps.AddParameter("VerifyOnly", true);
                        }
                        else
                        {
                            ps.AddArgument(a);
                        }
                    }

                    ps.Invoke();

                    if (ps.HadErrors && ps.Streams.Error.Count > 0)
                    {
                        StringBuilder errSb = new StringBuilder();
                        foreach (ErrorRecord er in ps.Streams.Error)
                        {
                            errSb.AppendLine(er.ToString());
                        }
                        MessageBox.Show("运行出错：\n" + errSb.ToString(), "项目规范助手", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    }
                }
            }
        }
        catch (Exception ex)
        {
            MessageBox.Show("启动失败：\n" + ex.Message, "项目规范助手", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
