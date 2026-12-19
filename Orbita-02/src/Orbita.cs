using System;
using System.IO;
using System.Windows.Forms;
using System.Drawing;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Reflection;
using System.Runtime.CompilerServices;

static class Orbita {
    static readonly string Root=AppDomain.CurrentDomain.BaseDirectory;
    static readonly string Runtime=Path.Combine(Root,"runtime");
    [STAThread]
    static int Main(string[] args) {
        AppDomain.CurrentDomain.AssemblyResolve+=delegate(object sender,ResolveEventArgs e){
            string name = new AssemblyName(e.Name).Name;
            if(name!="Microsoft.Web.WebView2.Core" && name!="Microsoft.Web.WebView2.WinForms") return null;
            return Assembly.LoadFrom(Path.Combine(Runtime,name+".dll"));
        };
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try { return Launch(args.Length==1 && args[0]=="--smoke"); }
        catch(Exception error) { if(args.Length==0)MessageBox.Show(error.Message,"Orbita");return 3; }
    }
    [MethodImpl(MethodImplOptions.NoInlining)]
    static int Launch(bool smoke){
        int result=smoke?1:0;
        CoreWebView2Environment.SetLoaderDllFolderPath(Runtime);
        using(Form win=new Form())
        using(WebView2 web=new WebView2()){
            win.Text="轨道  ·  Orbita 02";
            win.Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            win.BackColor=Color.FromArgb(39,46,70);
            win.StartPosition=FormStartPosition.CenterScreen;
            Rectangle screen=Screen.PrimaryScreen.WorkingArea;
            win.ClientSize=new Size(Math.Min(screen.Width-50,1380),Math.Min(screen.Height-82,864));
            win.MinimumSize=new Size(650,470);
            if(smoke){win.Opacity=0;win.ShowInTaskbar=false;}
            web.Dock=DockStyle.Fill;
            web.DefaultBackgroundColor=win.BackColor;
            win.Controls.Add(web);
            win.Shown+=async delegate{
                try{
                    var profile=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Orbita",smoke?"TestProfile":"WebView");
                    var env=await CoreWebView2Environment.CreateAsync(null,profile);
                    await web.EnsureCoreWebView2Async(env);
                    web.CoreWebView2.Settings.AreDefaultContextMenusEnabled=false;
                    web.CoreWebView2.Settings.IsZoomControlEnabled=false;
                    web.CoreWebView2.Settings.IsStatusBarEnabled=false;
                    web.CoreWebView2.Settings.AreBrowserAcceleratorKeysEnabled=false;
                    web.CoreWebView2.Settings.IsWebMessageEnabled=false;
                    web.CoreWebView2.Settings.AreHostObjectsAllowed=false;
                    string html=new Uri(Path.Combine(Root,"Orbita.html")).AbsoluteUri;
                    web.CoreWebView2.NavigationStarting+=(s,e)=>{if(e.Uri!=html)e.Cancel=true;};
                    web.CoreWebView2.NewWindowRequested+=(s,e)=>{e.Handled=true;};
                    web.CoreWebView2.NavigationCompleted+=async delegate(object s,CoreWebView2NavigationCompletedEventArgs e){
                        if(!smoke){web.Focus();return;}
                        try{
                            await Task.Delay(360);
                            if(!e.IsSuccess)result=4;
                            else{
                              string check=await web.ExecuteScriptAsync("!!(typeof actor==='object' && gl && gl.getError()===0 && actor.clock>0 && destination(actor.pos,'sofa') && document.getElementById('fatal').hidden)");
                              result=check=="true"?0:5;
                            }
                        }catch{result=6;}
                        win.Close();
                    };
                    web.CoreWebView2.Navigate(html);
                }catch(Exception error){
                    result=2;
                    if(!smoke) MessageBox.Show("请用 Edge 或 Chrome 打开同目录的 Orbita.html。\n\n"+error.Message,"轨道");
                    win.Close();
                }
            };
            Application.Run(win);
        }
        return result;
    }
}
