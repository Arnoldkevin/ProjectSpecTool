using System;
using System.Diagnostics;
using System.IO;
using System.Text;

class Launcher
{
    [STAThread]
    static void Main(string[] args)
    {
        string baseDir = AppDomain.CurrentDomain.BaseDirectory;
        string script = Path.Combine(baseDir, "ProjectSpecTool.ps1");
        StringBuilder sb = new StringBuilder("-NoProfile -ExecutionPolicy Bypass -File \"" + script + "\"");
        foreach (string a in args)
        {
            sb.Append(" ");
            if (a.IndexOf(' ') >= 0)
            {
                sb.Append("\"").Append(a.Replace("\"", "\\\"")).Append("\"");
            }
            else
            {
                sb.Append(a);
            }
        }
        ProcessStartInfo psi = new ProcessStartInfo();
        psi.FileName = "powershell.exe";
        psi.Arguments = sb.ToString();
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        psi.WorkingDirectory = baseDir;
        Process.Start(psi);
    }
}
