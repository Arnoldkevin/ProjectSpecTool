# ProjectSpecTool.ps1 - Windows WPF GUI for Video Post-Production Naming & Scaffolding
param([int]$StartTab = 0)

Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName PresentationCore
Add-Type -AssemblyName WindowsBase
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName Microsoft.VisualBasic

. (Join-Path $PSScriptRoot "core\ProjectSpecCore.ps1")
Save-ToolRootMarker

$globalCfg = Get-GlobalConfig

# 任务栏图标：程序由 项目规范助手.exe 转发给 powershell.exe 运行，窗口归属于
# powershell 进程，Windows 因此按 PowerShell 分组并显示 PowerShell 图标。
# 必须在本进程创建任何窗口之前声明 AppUserModelID 才生效，所以放在最前面。
try {
    Add-Type -Namespace Win32 -Name ShellHelper -MemberDefinition @'
[DllImport("shell32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
public static extern void SetCurrentProcessExplicitAppUserModelID(string AppID);
'@
    [Win32.ShellHelper]::SetCurrentProcessExplicitAppUserModelID("ChenKaiwen.ProjectSpecTool")
} catch { }

[xml]$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="项目规范助手 - AE / C4D / Blender / 交付归档工具"
        Height="740" Width="880" MinHeight="660" MinWidth="780"
        WindowStartupLocation="CenterScreen"
        Background="#F4F6F9" FontFamily="Microsoft YaHei UI" FontSize="13">
    <Window.Resources>
        <!-- 统一按钮外观：圆角 + 悬停反馈 + 禁用态变灰。
             默认 WPF 按钮是直角且禁用时几乎看不出来，配合"未选预设时不可应用"会把用户搞懵。 -->
        <Style x:Key="BaseBtn" TargetType="Button">
            <Setter Property="Padding" Value="14,7"/>
            <Setter Property="Margin" Value="4"/>
            <Setter Property="BorderThickness" Value="0"/>
            <Setter Property="Cursor" Value="Hand"/>
            <Setter Property="FontSize" Value="13"/>
            <Setter Property="Template">
                <Setter.Value>
                    <ControlTemplate TargetType="Button">
                        <Border x:Name="bd" Background="{TemplateBinding Background}" CornerRadius="6" Padding="{TemplateBinding Padding}">
                            <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
                        </Border>
                        <ControlTemplate.Triggers>
                            <Trigger Property="IsMouseOver" Value="True">
                                <Setter TargetName="bd" Property="Opacity" Value="0.87"/>
                            </Trigger>
                            <Trigger Property="IsPressed" Value="True">
                                <Setter TargetName="bd" Property="Opacity" Value="0.72"/>
                            </Trigger>
                            <Trigger Property="IsEnabled" Value="False">
                                <Setter TargetName="bd" Property="Background" Value="#E2E8F0"/>
                                <Setter TargetName="bd" Property="Opacity" Value="0.75"/>
                            </Trigger>
                        </ControlTemplate.Triggers>
                    </ControlTemplate>
                </Setter.Value>
            </Setter>
        </Style>
        <Style TargetType="Button" BasedOn="{StaticResource BaseBtn}">
            <Setter Property="Background" Value="#2563EB"/>
            <Setter Property="Foreground" Value="White"/>
        </Style>
        <Style x:Key="SecondaryBtn" TargetType="Button" BasedOn="{StaticResource BaseBtn}">
            <Setter Property="Padding" Value="11,6"/>
            <Setter Property="Background" Value="#E2E8F0"/>
            <Setter Property="Foreground" Value="#1E293B"/>
        </Style>
        <Style x:Key="GreenBtn" TargetType="Button" BasedOn="{StaticResource BaseBtn}">
            <Setter Property="Background" Value="#16A34A"/>
            <Setter Property="Foreground" Value="White"/>
        </Style>
        <Style TargetType="TextBox">
            <Setter Property="Padding" Value="6,4"/>
            <Setter Property="VerticalContentAlignment" Value="Center"/>
            <Setter Property="BorderBrush" Value="#CBD5E1"/>
            <Setter Property="BorderThickness" Value="1"/>
        </Style>
        <Style TargetType="ComboBox">
            <Setter Property="Padding" Value="6,4"/>
            <Setter Property="VerticalContentAlignment" Value="Center"/>
        </Style>
    </Window.Resources>

    <Grid Margin="12">
        <Grid.RowDefinitions>
            <RowDefinition Height="Auto"/>
            <RowDefinition Height="*"/>
            <RowDefinition Height="Auto"/>
        </Grid.RowDefinitions>

        <!-- Top Status Bar -->
        <Border Grid.Row="0" Background="White" CornerRadius="6" Padding="12,8" Margin="0,0,0,10" BorderBrush="#E2E8F0" BorderThickness="1">
            <Grid>
                <Grid.ColumnDefinitions>
                    <ColumnDefinition Width="*"/>
                    <ColumnDefinition Width="Auto"/>
                    <ColumnDefinition Width="Auto"/>
                </Grid.ColumnDefinitions>
                <StackPanel Orientation="Vertical">
                    <TextBlock Text="当前激活项目（AE / C4D 新建未命名工程时默认使用此项目）：" FontSize="11" Foreground="#64748B"/>
                    <TextBlock x:Name="TxtActiveProject" Text="未选择项目" FontWeight="Bold" Foreground="#0F172A" Margin="0,2,0,0"/>
                </StackPanel>
                <StackPanel Grid.Column="1" Orientation="Horizontal" VerticalAlignment="Center" Margin="12,0">
                    <TextBlock Text="默认署名：" VerticalAlignment="Center" Foreground="#475569"/>
                    <TextBox x:Name="TxtTopAuthor" Width="90" Margin="4,0"/>
                    <Button x:Name="BtnSaveTopAuthor" Content="保存署名" Style="{StaticResource SecondaryBtn}"/>
                </StackPanel>
                <StackPanel Grid.Column="2" Orientation="Horizontal" VerticalAlignment="Center">
                    <Button x:Name="BtnOpenActiveDir" Content="打开项目文件夹" Style="{StaticResource SecondaryBtn}"/>
                    <Button x:Name="BtnDeactivateTop" Content="取消激活" Style="{StaticResource SecondaryBtn}"/>
                </StackPanel>
            </Grid>
        </Border>

        <!-- Main Tabs -->
        <TabControl x:Name="MainTabs" Grid.Row="1" Background="White" BorderBrush="#E2E8F0">
            <TabControl.Resources>
                <!-- 固定宽度，保证 5 个页签始终在一行。原先标题太长（合计约 990px）
                     超过 880 窗口宽度被折成两行，WPF 换行时选中项会跳行。 -->
                <Style TargetType="TabItem">
                    <Setter Property="Width" Value="168"/>
                    <Setter Property="Padding" Value="0,9"/>
                    <Setter Property="FontSize" Value="13"/>
                    <Setter Property="HorizontalContentAlignment" Value="Center"/>
                    <Style.Triggers>
                        <Trigger Property="IsSelected" Value="True">
                            <Setter Property="FontWeight" Value="SemiBold"/>
                            <Setter Property="Foreground" Value="#1D4ED8"/>
                        </Trigger>
                        <Trigger Property="IsSelected" Value="False">
                            <Setter Property="Foreground" Value="#64748B"/>
                        </Trigger>
                    </Style.Triggers>
                </Style>
            </TabControl.Resources>
            <!-- Tab 1: New / Link Project -->
            <TabItem Header="1  新建项目">
                <ScrollViewer VerticalScrollBarVisibility="Auto" Padding="14">
                    <StackPanel>
                        <GroupBox Header="新建标准项目（直接创建在项目根目录下）" Padding="10" Margin="0,0,0,12">
                            <Grid>
                                <Grid.RowDefinitions>
                                    <RowDefinition Height="Auto"/>
                                    <RowDefinition Height="Auto"/>
                                    <RowDefinition Height="Auto"/>
                                    <RowDefinition Height="Auto"/>
                                    <RowDefinition Height="Auto"/>
                                    <RowDefinition Height="Auto"/>
                                </Grid.RowDefinitions>
                                <Grid.ColumnDefinitions>
                                    <ColumnDefinition Width="105"/>
                                    <ColumnDefinition Width="*"/>
                                    <ColumnDefinition Width="105"/>
                                    <ColumnDefinition Width="*"/>
                                </Grid.ColumnDefinitions>

                                <TextBlock Grid.Row="0" Grid.Column="0" x:Name="LblProjCategory" Text="所属分组：" VerticalAlignment="Center" Margin="0,5" Visibility="Collapsed"/>
                                <ComboBox Grid.Row="0" Grid.Column="1" Grid.ColumnSpan="3" x:Name="CmbProjCategory" Margin="0,5" Visibility="Collapsed" ToolTip="由当前规范 rules.json 的 project.categories 自动提供"/>

                                <TextBlock Grid.Row="1" Grid.Column="0" Text="项目编号：" VerticalAlignment="Center" Margin="0,5"/>
                                <StackPanel Grid.Row="1" Grid.Column="1" Orientation="Horizontal" Margin="0,5,12,5">
                                    <TextBox x:Name="TxtProjId" Width="90"/>
                                    <Button x:Name="BtnRefreshId" Content="自动检测" Style="{StaticResource SecondaryBtn}" Margin="6,0,0,0"/>
                                </StackPanel>

                                <TextBlock Grid.Row="1" Grid.Column="2" Text="启动日期：" VerticalAlignment="Center" Margin="0,5"/>
                                <TextBox Grid.Row="1" Grid.Column="3" x:Name="TxtStartDate" Margin="0,5"/>

                                <TextBlock Grid.Row="2" Grid.Column="0" Text="客户名称：" VerticalAlignment="Center" Margin="0,5"/>
                                <TextBox Grid.Row="2" Grid.Column="1" x:Name="TxtClientName" Margin="0,5,12,5"/>

                                <TextBlock Grid.Row="2" Grid.Column="2" Text="项目类型：" VerticalAlignment="Center" Margin="0,5"/>
                                <ComboBox Grid.Row="2" Grid.Column="3" x:Name="CmbProjectType" IsEditable="True" Margin="0,5" ToolTip="可下拉选择或直接输入，如：企业宣传片、片头、片尾、三维动画">
                                    <ComboBoxItem Content="企业宣传片"/>
                                    <ComboBoxItem Content="产品宣传片"/>
                                    <ComboBoxItem Content="片头"/>
                                    <ComboBoxItem Content="片尾"/>
                                    <ComboBoxItem Content="三维动画"/>
                                    <ComboBoxItem Content="发布会主视觉"/>
                                    <ComboBoxItem Content="短视频"/>
                                </ComboBox>

                                <TextBlock Grid.Row="3" Grid.Column="0" Text="文件前缀(短名)：" VerticalAlignment="Center" Margin="0,5"/>
                                <TextBox Grid.Row="3" Grid.Column="1" x:Name="TxtFilePrefix" Margin="0,5,12,5" ToolTip="每个工程和成片文件名最前面的短名称（自动拼接，不满意可微调）"/>

                                <TextBlock Grid.Row="3" Grid.Column="2" Text="制作人署名：" VerticalAlignment="Center" Margin="0,5"/>
                                <TextBox Grid.Row="3" Grid.Column="3" x:Name="TxtCreateAuthor" Margin="0,5"/>

                                <TextBlock Grid.Row="4" Grid.Column="0" Text="生成预览：" VerticalAlignment="Center" Foreground="#64748B" Margin="0,5"/>
                                <TextBlock Grid.Row="4" Grid.Column="1" Grid.ColumnSpan="3" x:Name="TxtPreviewProjPath" Foreground="#2563EB" VerticalAlignment="Center" TextWrapping="Wrap" Margin="0,5"/>

                                <StackPanel Grid.Row="5" Grid.Column="1" Grid.ColumnSpan="3" Orientation="Horizontal" Margin="0,8,0,0">
                                    <Button x:Name="BtnCreateProject" Content="一键创建项目文件夹 + 门牌" Style="{StaticResource GreenBtn}"/>
                                    <TextBlock x:Name="TxtCreateHint" Text="将按当前规范自动生成整套子目录与项目说明" VerticalAlignment="Center" Foreground="#64748B" FontSize="11" Margin="8,0,0,0"/>
                                </StackPanel>
                            </Grid>
                        </GroupBox>

                        <GroupBox Header="已有项目列表（双击设为当前激活项目 — 新建未命名工程默认归入此项目）" Padding="10">
                            <Grid>
                                <Grid.RowDefinitions>
                                    <RowDefinition Height="Auto"/>
                                    <RowDefinition Height="180"/>
                                </Grid.RowDefinitions>
                                <StackPanel Grid.Row="0" Orientation="Horizontal" Margin="0,0,0,8">
                                    <Button x:Name="BtnLinkExisting" Content="关联老项目（只放小标签，绝不改原文件）" Style="{StaticResource SecondaryBtn}"/>
                                    <Button x:Name="BtnSetSelectedActive" Content="设为当前激活项目" Style="{StaticResource SecondaryBtn}"/>
                                    <Button x:Name="BtnClearActive" Content="取消激活项目" Style="{StaticResource SecondaryBtn}"/>
                                    <Button x:Name="BtnRefreshProjects" Content="刷新列表" Style="{StaticResource SecondaryBtn}"/>
                                </StackPanel>
                                <ListView Grid.Row="1" x:Name="LstProjects" BorderBrush="#CBD5E1" BorderThickness="1">
                                    <ListView.View>
                                        <GridView>
                                            <GridViewColumn Header="激活状态" Width="88" DisplayMemberBinding="{Binding ActiveLabel}"/>
                                            <GridViewColumn Header="项目文件夹名称" Width="280" DisplayMemberBinding="{Binding Name}"/>
                                            <GridViewColumn Header="文件前缀" Width="115" DisplayMemberBinding="{Binding FilePrefix}"/>
                                            <GridViewColumn Header="门牌状态" Width="80" DisplayMemberBinding="{Binding MetaStatus}"/>
                                            <GridViewColumn Header="完整路径" Width="240" DisplayMemberBinding="{Binding Path}"/>
                                        </GridView>
                                    </ListView.View>
                                </ListView>
                            </Grid>
                        </GroupBox>
                    </StackPanel>
                </ScrollViewer>
            </TabItem>

            <!-- Tab 2: Engineering Overview & Bookmarks -->
            <TabItem Header="2  工程总览">
                <Grid Margin="14">
                    <Grid.RowDefinitions>
                        <RowDefinition Height="Auto"/>
                        <RowDefinition Height="Auto"/>
                        <RowDefinition Height="2*" MinHeight="150"/>
                        <RowDefinition Height="6"/>
                        <RowDefinition Height="1*" MinHeight="120"/>
                    </Grid.RowDefinitions>

                    <Border Grid.Row="0" Background="#EFF6FF" CornerRadius="4" Padding="8,6" Margin="0,0,0,8">
                        <TextBlock Text="不改原工程文件名、不移动文件夹位置，仅在工具内部标注工程等级（★主工程 / ☆重点 / 测试）和详细多行备注，AE / C4D / Blender 插件会自动同步读取。" Foreground="#1E40AF" FontSize="12" TextWrapping="Wrap"/>
                    </Border>

                    <Grid Grid.Row="1" Margin="0,0,0,8">
                        <Grid.ColumnDefinitions>
                            <ColumnDefinition Width="75"/>
                            <ColumnDefinition Width="*"/>
                            <ColumnDefinition Width="Auto"/>
                            <ColumnDefinition Width="130"/>
                            <ColumnDefinition Width="Auto"/>
                            <ColumnDefinition Width="Auto"/>
                            <ColumnDefinition Width="Auto"/>
                        </Grid.ColumnDefinitions>
                        <TextBlock Grid.Column="0" Text="查看项目：" VerticalAlignment="Center"/>
                        <ComboBox Grid.Column="1" x:Name="CmbOverviewProject" Margin="0,0,8,0"/>
                        <TextBlock Grid.Column="2" Text="搜索：" VerticalAlignment="Center" Margin="0,0,4,0"/>
                        <TextBox Grid.Column="3" x:Name="TxtSearchOverview" Margin="0,0,8,0" ToolTip="按文件名或备注关键词实时筛选"/>
                        <ComboBox Grid.Column="4" x:Name="CmbKindFilter" Width="116" Margin="0,0,8,0"/>
                        <CheckBox Grid.Column="5" x:Name="ChkStarredOnly" Content="只看 ★/☆" VerticalAlignment="Center" Margin="0,0,8,0"/>
                        <Button Grid.Column="6" x:Name="BtnScanOverview" Content="刷新" Style="{StaticResource SecondaryBtn}"/>
                    </Grid>

                    <ListView Grid.Row="2" x:Name="LstEngFiles" BorderBrush="#CBD5E1" BorderThickness="1">
                        <ListView.View>
                            <GridView>
                                <GridViewColumn Header="标记" Width="82" DisplayMemberBinding="{Binding StarLabel}"/>
                                <GridViewColumn Header="类型" Width="48" DisplayMemberBinding="{Binding Kind}"/>
                                <GridViewColumn Header="工程文件名" Width="265" DisplayMemberBinding="{Binding FileName}"/>
                                <GridViewColumn Header="工程备注" Width="260" DisplayMemberBinding="{Binding NotePreview}"/>
                                <GridViewColumn Header="修改时间" Width="125" DisplayMemberBinding="{Binding Modified}"/>
                            </GridView>
                        </ListView.View>
                    </ListView>

                    <GridSplitter Grid.Row="3" Height="6" HorizontalAlignment="Stretch" VerticalAlignment="Center" Background="#E2E8F0" ResizeDirection="Rows" ShowsPreview="True" Cursor="SizeNS" ToolTip="上下拖动可调整工程列表与备注框高度"/>

                    <Border Grid.Row="4" Background="#F8FAFC" BorderBrush="#E2E8F0" BorderThickness="1" CornerRadius="6" Padding="10" Margin="0,4,0,0">
                        <Grid>
                            <Grid.RowDefinitions>
                                <RowDefinition Height="Auto"/>
                                <RowDefinition Height="*"/>
                            </Grid.RowDefinitions>
                            <StackPanel Grid.Row="0" Orientation="Horizontal" Margin="0,0,0,6">
                                <Button x:Name="BtnStarMain" Content="标为 ★ 主工程" Style="{StaticResource GreenBtn}"/>
                                <Button x:Name="BtnStarKey" Content="标为 ☆ 重点工程"/>
                                <Button x:Name="BtnStarTest" Content="标为 测试工程" Style="{StaticResource SecondaryBtn}"/>
                                <Button x:Name="BtnStarClear" Content="取消标记" Style="{StaticResource SecondaryBtn}"/>
                                <Button x:Name="BtnOpenEngFile" Content="用软件打开选中工程" Style="{StaticResource SecondaryBtn}" Margin="16,4,4,4"/>
                                <Button x:Name="BtnOpenMemoTxt" Content="查看工程备忘.txt" Style="{StaticResource SecondaryBtn}"/>
                            </StackPanel>
                            <Grid Grid.Row="1">
                                <Grid.ColumnDefinitions>
                                    <ColumnDefinition Width="75"/>
                                    <ColumnDefinition Width="*"/>
                                    <ColumnDefinition Width="Auto"/>
                                </Grid.ColumnDefinitions>
                                <TextBlock Grid.Column="0" Text="工程备注：" VerticalAlignment="Top" Margin="0,4,0,0"/>
                                <TextBox Grid.Column="1" x:Name="TxtSelectedNote" Margin="0,0,6,0" AcceptsReturn="True" TextWrapping="Wrap" VerticalScrollBarVisibility="Auto" MinHeight="64" VerticalAlignment="Stretch" VerticalContentAlignment="Top" ToolTip="选中上方工程后，可填写多行备注（如 1. 2. 3. 分点说明）；拖动上方分隔条可调大输入区域"/>
                                <Button Grid.Column="2" x:Name="BtnSaveFileNote" Content="保存备注" VerticalAlignment="Top"/>
                            </Grid>
                        </Grid>
                    </Border>
                </Grid>
            </TabItem>

            <!-- Tab 3: File Rename & Archive -->
            <TabItem Header="3  改名归档">
                <Grid Margin="14">
                    <Grid.RowDefinitions>
                        <RowDefinition Height="Auto"/>
                        <RowDefinition Height="Auto"/>
                        <RowDefinition Height="Auto"/>
                        <RowDefinition Height="*"/>
                        <RowDefinition Height="Auto"/>
                    </Grid.RowDefinitions>

                    <Grid Grid.Row="0" Margin="0,0,0,8">
                        <Grid.ColumnDefinitions>
                            <ColumnDefinition Width="95"/>
                            <ColumnDefinition Width="*"/>
                            <ColumnDefinition Width="85"/>
                            <ColumnDefinition Width="150"/>
                        </Grid.ColumnDefinitions>
                        <TextBlock Grid.Column="0" Text="目标项目：" VerticalAlignment="Center"/>
                        <ComboBox Grid.Column="1" x:Name="CmbTargetProject" Margin="0,0,10,0"/>
                        <TextBlock Grid.Column="2" Text="文件前缀：" VerticalAlignment="Center"/>
                        <TextBox Grid.Column="3" x:Name="TxtRenamePrefix"/>
                    </Grid>

                    <Grid Grid.Row="1" Margin="0,0,0,8">
                        <Grid.ColumnDefinitions>
                            <ColumnDefinition Width="95"/>
                            <ColumnDefinition Width="*"/>
                            <ColumnDefinition Width="85"/>
                            <ColumnDefinition Width="150"/>
                        </Grid.ColumnDefinitions>
                        <TextBlock Grid.Column="0" Text="文件用途：" VerticalAlignment="Center"/>
                        <ComboBox Grid.Column="1" x:Name="CmbRuleType" Margin="0,0,10,0"/>
                        <TextBlock Grid.Column="2" Text="分辨率：" VerticalAlignment="Center"/>
                        <ComboBox Grid.Column="3" x:Name="CmbRes" IsEditable="True">
                            <ComboBoxItem Content="1080p"/>
                            <ComboBoxItem Content="4K"/>
                            <ComboBoxItem Content="1080x1920"/>
                            <ComboBoxItem Content="2K"/>
                        </ComboBox>
                    </Grid>

                    <Grid Grid.Row="2" Margin="0,0,0,10">
                        <Grid.ColumnDefinitions>
                            <ColumnDefinition Width="95"/>
                            <ColumnDefinition Width="*"/>
                            <ColumnDefinition Width="85"/>
                            <ColumnDefinition Width="180"/>
                        </Grid.ColumnDefinitions>
                        <TextBlock Grid.Column="0" Text="内容/场景名：" VerticalAlignment="Center"/>
                        <TextBox Grid.Column="1" x:Name="TxtContentName" Margin="0,0,10,0" Text="主合成"/>
                        <TextBlock Grid.Column="2" Text="版本号：" VerticalAlignment="Center"/>
                        <StackPanel Grid.Column="3" Orientation="Horizontal">
                            <TextBox x:Name="TxtVersion" Width="75" Text="V01"/>
                            <Button x:Name="BtnVerV01" Content="V01" Style="{StaticResource SecondaryBtn}" Padding="6,4" Margin="4,0,0,0"/>
                            <Button x:Name="BtnVerV02" Content="V02" Style="{StaticResource SecondaryBtn}" Padding="6,4" Margin="2,0,0,0"/>
                            <Button x:Name="BtnVerVF" Content="VF" Style="{StaticResource SecondaryBtn}" Padding="6,4" Margin="2,0,0,0"/>
                        </StackPanel>
                    </Grid>

                    <!-- Drag & Drop Zone -->
                    <Border Grid.Row="3" x:Name="DropZone" AllowDrop="True" Background="#F8FAFC" BorderBrush="#94A3B8" BorderThickness="2" CornerRadius="8" Padding="12">
                        <Grid>
                            <Grid.RowDefinitions>
                                <RowDefinition Height="Auto"/>
                                <RowDefinition Height="Auto"/>
                                <RowDefinition Height="*"/>
                                <RowDefinition Height="Auto"/>
                            </Grid.RowDefinitions>
                            <Border Grid.Row="0" Background="#FEF3C7" CornerRadius="4" Padding="8,6" Margin="0,0,0,8">
                                <TextBlock Text="用途：把 AI 图片/视频、Word 文档、或 PR 导出的成品视频按规范改名归位。&#x0a;⚠️ 注意：已被 AE / PR 工程链接引用的素材或贴图，请勿直接移动改名，以免工程丢链接！" Foreground="#92400E" FontSize="12" TextWrapping="Wrap"/>
                            </Border>
                            <StackPanel Grid.Row="1" Orientation="Horizontal" Margin="0,0,0,6">
                                <CheckBox x:Name="ChkKeepOriginal" Content="保留原文件（仅复制改名过去，不删源文件，更安全）" IsChecked="True" VerticalAlignment="Center" FontWeight="SemiBold" Foreground="#0F172A"/>
                            </StackPanel>
                            <ListBox Grid.Row="2" x:Name="LstDroppedFiles" BorderBrush="#CBD5E1" BorderThickness="1" AllowDrop="True"/>
                            <StackPanel Grid.Row="3" Orientation="Vertical" Margin="0,8,0,0">
                                <TextBlock Text="生成路径与文件名预览：" FontSize="11" Foreground="#64748B"/>
                                <TextBox x:Name="TxtRenamePreview" IsReadOnly="True" Background="#EEF2FF" Foreground="#1E3A8A" FontWeight="Bold" Margin="0,3,0,0"/>
                            </StackPanel>
                        </Grid>
                    </Border>

                    <StackPanel Grid.Row="4" Orientation="Horizontal" Margin="0,10,0,0">
                        <Button x:Name="BtnExecMove" Content="执行规范改名并归档" Style="{StaticResource GreenBtn}"/>
                        <Button x:Name="BtnCopyFileName" Content="仅复制规范文件名（给 PR 导出粘贴）"/>
                        <Button x:Name="BtnCopyDirPath" Content="复制目标文件夹路径" Style="{StaticResource SecondaryBtn}"/>
                        <Button x:Name="BtnOpenRuleDir" Content="打开目标文件夹" Style="{StaticResource SecondaryBtn}"/>
                        <Button x:Name="BtnClearDrop" Content="清空列表" Style="{StaticResource SecondaryBtn}"/>
                    </StackPanel>
                </Grid>
            </TabItem>

            <!-- Tab 4: Settings & Plugins -->
            <TabItem Header="4  插件与设置">
                <ScrollViewer VerticalScrollBarVisibility="Auto" Padding="14">
                    <StackPanel>
                        <GroupBox Header="全局路径与默认参数" Padding="10" Margin="0,0,0,12">
                            <Grid>
                                <Grid.RowDefinitions>
                                    <RowDefinition Height="Auto"/>
                                    <RowDefinition Height="Auto"/>
                                    <RowDefinition Height="Auto"/>
                                </Grid.RowDefinitions>
                                <Grid.ColumnDefinitions>
                                    <ColumnDefinition Width="120"/>
                                    <ColumnDefinition Width="*"/>
                                    <ColumnDefinition Width="Auto"/>
                                </Grid.ColumnDefinitions>

                                <TextBlock Grid.Row="0" Grid.Column="0" Text="项目总根目录：" VerticalAlignment="Center" Margin="0,5"/>
                                <TextBox Grid.Row="0" Grid.Column="1" x:Name="TxtCfgRoot" Margin="0,5"/>
                                <Button Grid.Row="0" Grid.Column="2" x:Name="BtnBrowseRoot" Content="浏览..." Style="{StaticResource SecondaryBtn}"/>

                                <TextBlock Grid.Row="1" Grid.Column="0" Text="默认制作人署名：" VerticalAlignment="Center" Margin="0,5"/>
                                <TextBox Grid.Row="1" Grid.Column="1" x:Name="TxtCfgAuthor" Margin="0,5"/>

                                <StackPanel Grid.Row="2" Grid.Column="1" Orientation="Horizontal" Margin="0,8,0,0">
                                    <Button x:Name="BtnSaveSettings" Content="保存全局设置" Style="{StaticResource GreenBtn}"/>
                                    <Button x:Name="BtnCreateShortcut" Content="在桌面创建快捷方式" Style="{StaticResource SecondaryBtn}"/>
                                </StackPanel>
                            </Grid>
                        </GroupBox>

                        <GroupBox Header="AE / C4D / Blender 已安装的自动化插件状态" Padding="10">
                            <StackPanel>
                                <StackPanel Orientation="Horizontal" Margin="0,0,0,8">
                                    <Button x:Name="BtnInstallPlugins" Content="一键安装 / 更新 AE / C4D / Blender 插件" Style="{StaticResource GreenBtn}"/>
                                    <Button x:Name="BtnRefreshPlugins" Content="刷新检测" Style="{StaticResource SecondaryBtn}"/>
                                </StackPanel>
                                <TextBlock x:Name="TxtPluginStatus" TextWrapping="Wrap" FontFamily="Consolas" Background="#F8FAFC" Padding="10"/>
                                <TextBlock Text="使用提示：&#x0a;• After Effects：在顶部菜单【窗口(Window)】最下方打开【项目规范助手.jsx】，停靠在工作区即可。&#x0a;• Cinema 4D (2023 ~ 2026)：在顶部菜单【扩展(Extensions)】里打开【项目规范助手】插件面板，可直接停靠。&#x0a;• Blender (2.80 ~ 4.x+)：首次安装后在【编辑 → 偏好设置 → 插件(Add-ons)】搜索并勾选启用 ProjectSpecTool，即可在 3D 视图右侧边栏(N 键 → 项目规范)使用。" Foreground="#475569" TextWrapping="Wrap" Margin="0,8,0,0"/>
                            </StackPanel>
                        </GroupBox>
                    </StackPanel>
                </ScrollViewer>
            </TabItem>

            <!-- Tab 5: AI Spec Center & Rules Overview -->
            <TabItem Header="5  AI 规范">
                <Grid Margin="14">
                    <Grid.RowDefinitions>
                        <RowDefinition Height="Auto"/>
                        <RowDefinition Height="*"/>
                        <RowDefinition Height="Auto"/>
                    </Grid.RowDefinitions>

                    <!-- 顺序：先看"我现在的方案长什么样"→ 再决定要不要换 → 最后才是"用 AI 重新设计"
                         原先 AI 卡片占着最显眼的第一屏，用户打开这一页不知道该看哪里。 -->
                    <!-- AI Architect Banner（底部，想重新设计规范时才用） -->
                    <Border Grid.Row="2" Background="#EFF6FF" BorderBrush="#BFDBFE" BorderThickness="1" CornerRadius="6" Padding="12" Margin="0,10,0,0">
                        <Grid>
                            <Grid.ColumnDefinitions>
                                <ColumnDefinition Width="*"/>
                                <ColumnDefinition Width="Auto"/>
                            </Grid.ColumnDefinitions>
                            <StackPanel Grid.Column="0" Margin="0,0,12,0">
                                <TextBlock Text="AI 规范架构师（内置 Skill：skills\project-spec-architect\SKILL.md）" FontWeight="Bold" Foreground="#1E3A8A" FontSize="13"/>
                                <TextBlock Text="1. 先由 AI 帮你梳理并确认自己的项目文件夹结构与命名习惯（支持扫描老项目反推，或对话从零设计）。&#x0a;2. 你确认满意后，AI 会生成《项目规范手册.md》和 rules.json，桌面端与 AE / C4D / Blender 自动适配生效。" Foreground="#1E40AF" FontSize="12" TextWrapping="Wrap" Margin="0,4,0,0"/>
                            </StackPanel>
                            <StackPanel Grid.Column="1" Orientation="Vertical" VerticalAlignment="Center">
                                <Button x:Name="BtnCopyAiPrompt" Content="复制 AI 规范生成指令" Style="{StaticResource GreenBtn}" Margin="0,0,0,4"/>
                                <StackPanel Orientation="Horizontal">
                                    <Button x:Name="BtnOpenManual" Content="查看规范手册" Style="{StaticResource SecondaryBtn}" Padding="8,4" Margin="0,0,4,0"/>
                                    <Button x:Name="BtnOpenRulesFile" Content="打开 rules.json" Style="{StaticResource SecondaryBtn}" Padding="8,4" Margin="0,0,4,0"/>
                                    <Button x:Name="BtnReloadRules" Content="重新加载规范" Style="{StaticResource SecondaryBtn}" Padding="8,4" Margin="0"/>
                                </StackPanel>
                            </StackPanel>
                        </Grid>
                    </Border>

                    <!-- Preset & Scheme Bar -->
                    <Border Grid.Row="0" Background="White" BorderBrush="#E2E8F0" BorderThickness="1" CornerRadius="6" Padding="10" Margin="0,0,0,10">
                        <Grid>
                            <Grid.ColumnDefinitions>
                                <ColumnDefinition Width="Auto"/>
                                <ColumnDefinition Width="210"/>
                                <ColumnDefinition Width="Auto"/>
                                <ColumnDefinition Width="*"/>
                                <ColumnDefinition Width="Auto"/>
                            </Grid.ColumnDefinitions>
                            <TextBlock Grid.Column="0" Text="快速切换预设：" VerticalAlignment="Center" FontWeight="SemiBold"/>
                            <ComboBox Grid.Column="1" x:Name="CmbRulePresets" Margin="6,0,6,0"/>
                            <Button Grid.Column="2" x:Name="BtnApplyPreset" Content="应用此预设"/>
                            <StackPanel Grid.Column="4" Orientation="Horizontal">
                                <Button x:Name="BtnImportRules" Content="导入方案" Style="{StaticResource SecondaryBtn}" ToolTip="从 json 文件导入别人分享的规范"/>
                                <Button x:Name="BtnExportRules" Content="导出分享" Style="{StaticResource SecondaryBtn}" ToolTip="把当前规范导出成 json 发给别人"/>
                                <Button x:Name="BtnUndoPreset" Content="撤销切换" Style="{StaticResource SecondaryBtn}" ToolTip="恢复到上一次切换预设之前的规范"/>
                                <Button x:Name="BtnResetRules" Content="恢复默认" Style="{StaticResource SecondaryBtn}" ToolTip="恢复到出厂自带的标准后期规范"/>
                            </StackPanel>
                        </Grid>
                    </Border>

                    <!-- Clean Read-Only Overview of Active Rules -->
                    <Grid Grid.Row="1">
                        <Grid.ColumnDefinitions>
                            <ColumnDefinition Width="320"/>
                            <ColumnDefinition Width="10"/>
                            <ColumnDefinition Width="*"/>
                        </Grid.ColumnDefinitions>

                        <GroupBox Grid.Column="0" x:Name="GrpCurrentScheme" Header="当前方案与目录结构" Padding="8">
                            <Grid>
                                <Grid.RowDefinitions>
                                    <RowDefinition Height="Auto"/>
                                    <RowDefinition Height="*"/>
                                </Grid.RowDefinitions>
                                <TextBlock Grid.Row="0" x:Name="TxtRuleSummary" TextWrapping="Wrap" Background="#F8FAFC" Padding="8" FontSize="12" Margin="0,0,0,8"/>
                                <TextBox Grid.Row="1" x:Name="TxtRuleFoldersPreview" IsReadOnly="True" AcceptsReturn="True" TextWrapping="NoWrap" VerticalScrollBarVisibility="Auto" HorizontalScrollBarVisibility="Auto" VerticalContentAlignment="Top" FontFamily="Consolas" FontSize="11" Background="#F8FAFC"/>
                            </Grid>
                        </GroupBox>

                        <GroupBox Grid.Column="2" Header="当前命名与输出规则一览（桌面 / AE / C4D / Blender 同步执行）" Padding="8">
                            <ListView x:Name="LstRuleOverview" BorderBrush="#CBD5E1" BorderThickness="1">
                                <ListView.View>
                                    <GridView>
                                        <GridViewColumn Header="规则名称" Width="120" DisplayMemberBinding="{Binding Label}"/>
                                        <GridViewColumn Header="适用界面" Width="105" DisplayMemberBinding="{Binding Apps}"/>
                                        <GridViewColumn Header="目标目录" Width="160" DisplayMemberBinding="{Binding Dir}"/>
                                        <GridViewColumn Header="实时生成示例" Width="210" DisplayMemberBinding="{Binding Preview}"/>
                                    </GridView>
                                </ListView.View>
                            </ListView>
                        </GroupBox>
                    </Grid>
                </Grid>
            </TabItem>
        </TabControl>

        <!-- Bottom Status Message -->
        <TextBlock Grid.Row="2" x:Name="TxtStatus" Text="就绪。" Foreground="#475569" Margin="2,8,2,0"/>
    </Grid>
</Window>
"@

$reader = New-Object System.Xml.XmlNodeReader $xaml
$window = [Windows.Markup.XamlReader]::Load($reader)

$icoPath = Join-Path $PSScriptRoot "app.ico"
if (Test-Path -LiteralPath $icoPath) {
    try { $window.Icon = [System.Windows.Media.Imaging.BitmapFrame]::Create([Uri]::new($icoPath)) } catch {}
}

# Bind controls
$ctrl = @{}
$xaml.SelectNodes("//*[@*[local-name()='Name']]") | ForEach-Object {
    $name = $_.GetAttribute("Name", "http://schemas.microsoft.com/winfx/2006/xaml")
    if ($name) { $ctrl[$name] = $window.FindName($name) }
}

$Script:BuiltinPresets = @(Get-BuiltinRulePresets)
$ctrl["CmbRulePresets"].Items.Clear()
# 第一项永远是「当前生效的方案」，方便用户从任意预设预览点回自己的现状。
$curItem = New-Object System.Windows.Controls.ComboBoxItem
$curItem.Content = "▶ 当前生效的方案"
$curItem.Tag = "CURRENT"
$ctrl["CmbRulePresets"].Items.Add($curItem) | Out-Null
foreach ($pr in $Script:BuiltinPresets) {
    $pi = New-Object System.Windows.Controls.ComboBoxItem
    $pi.Content = "预设：" + [string]$pr.schemeName
    $pi.Tag = $pr
    $ctrl["CmbRulePresets"].Items.Add($pi) | Out-Null
}
if ($ctrl["CmbRulePresets"].Items.Count -gt 0) { $ctrl["CmbRulePresets"].SelectedIndex = 0 }
# 默认选中的是「当前生效的方案」，此时没有可应用的东西
if ($ctrl["BtnApplyPreset"]) { $ctrl["BtnApplyPreset"].IsEnabled = $false }

function Refresh-RulesBindings {
    $rules = Get-SpecRules
    $prevTypeKey = if ($ctrl["CmbRuleType"].SelectedItem) { $ctrl["CmbRuleType"].SelectedItem.Tag } else { "" }
    $ctrl["CmbRuleType"].Items.Clear()
    $selRuleIdx = 0
    $idx = 0
    foreach ($r in @($rules.namingRules)) {
        $showDesk = if ($r.targetApps) { @($r.targetApps) -contains "desktop" } else { ($r.showInDesktop -ne $false) }
        if (-not $showDesk) { continue }
        $item = New-Object System.Windows.Controls.ComboBoxItem
        $item.Content = "$($r.label) → $($r.dir)"
        $item.Tag = $r.key
        $ctrl["CmbRuleType"].Items.Add($item) | Out-Null
        if ($prevTypeKey -and $r.key -eq $prevTypeKey) { $selRuleIdx = $idx }
        $idx++
    }
    if ($ctrl["CmbRuleType"].Items.Count -gt 0) { $ctrl["CmbRuleType"].SelectedIndex = $selRuleIdx }

    $prevKind = if ($ctrl["CmbKindFilter"].SelectedItem) { [string]$ctrl["CmbKindFilter"].SelectedItem.Tag } else { "ALL" }
    $ctrl["CmbKindFilter"].Items.Clear()
    $allItem = New-Object System.Windows.Controls.ComboBoxItem
    $allItem.Content = "全部软件"
    $allItem.Tag = "ALL"
    $ctrl["CmbKindFilter"].Items.Add($allItem) | Out-Null
    $selKindIdx = 0; $kIdx = 1
    foreach ($sa in (Get-ScanAppsSpec -Rules $rules)) {
        $exts = if ($sa.exts -and @($sa.exts).Count -gt 0) { @($sa.exts) } else { @($sa.ext) }
        $ki = New-Object System.Windows.Controls.ComboBoxItem
        $ki.Content = [string]$sa.label
        $ki.Tag = [string]$sa.kind
        $ctrl["CmbKindFilter"].Items.Add($ki) | Out-Null
        if ($prevKind -eq [string]$sa.kind) { $selKindIdx = $kIdx }
        $kIdx++
        if ($exts.Count -gt 1) {
            foreach ($ex in $exts) {
                $exLow = ([string]$ex).ToLowerInvariant()
                $subTag = if ($exLow -eq ".c4d") { "C4D" } elseif ($exLow -eq ".blend") { "BLENDER" } else { "EXT:$exLow" }
                $subLbl = if ($exLow -eq ".c4d") { "C4D (.c4d)" } elseif ($exLow -eq ".blend") { "Blender (.blend)" } else { "$($sa.kind) ($exLow)" }
                $subItem = New-Object System.Windows.Controls.ComboBoxItem
                $subItem.Content = $subLbl
                $subItem.Tag = $subTag
                $ctrl["CmbKindFilter"].Items.Add($subItem) | Out-Null
                if ($prevKind -eq $subTag) { $selKindIdx = $kIdx }
                $kIdx++
            }
        }
    }
    $ctrl["CmbKindFilter"].SelectedIndex = $selKindIdx

    $fmt = $rules.formats
    $v1 = Format-SpecVersion -Major 1 -Minor 0 -Mode "major" -Formats $fmt
    $v2 = Format-SpecVersion -Major 2 -Minor 0 -Mode "major" -Formats $fmt
    $vf = if ($fmt -and $fmt.finalTag) { [string]$fmt.finalTag } else { "VF" }
    $ctrl["BtnVerV01"].Content = $v1
    $ctrl["BtnVerV02"].Content = $v2
    $ctrl["BtnVerVF"].Content = $vf

    if ($rules.project.categories -and @($rules.project.categories).Count -gt 0) {
        $prevCat = if ($ctrl["CmbProjCategory"].SelectedItem) { [string]$ctrl["CmbProjCategory"].SelectedItem } else { "" }
        $ctrl["CmbProjCategory"].Items.Clear()
        $selCatIdx = 0; $cIdx = 0
        foreach ($cat in @($rules.project.categories)) {
            $cStr = ([string]$cat).Trim()
            if (-not $cStr) { continue }
            $ctrl["CmbProjCategory"].Items.Add($cStr) | Out-Null
            if ($prevCat -and $cStr -eq $prevCat) { $selCatIdx = $cIdx }
            $cIdx++
        }
        if ($ctrl["CmbProjCategory"].Items.Count -gt 0) {
            $ctrl["CmbProjCategory"].SelectedIndex = $selCatIdx
            $ctrl["LblProjCategory"].Visibility = [System.Windows.Visibility]::Visible
            $ctrl["CmbProjCategory"].Visibility = [System.Windows.Visibility]::Visible
        } else {
            $ctrl["LblProjCategory"].Visibility = [System.Windows.Visibility]::Collapsed
            $ctrl["CmbProjCategory"].Visibility = [System.Windows.Visibility]::Collapsed
        }
    } else {
        $ctrl["CmbProjCategory"].Items.Clear()
        $ctrl["LblProjCategory"].Visibility = [System.Windows.Visibility]::Collapsed
        $ctrl["CmbProjCategory"].Visibility = [System.Windows.Visibility]::Collapsed
    }

    if ($ctrl["TxtCreateHint"]) {
        $ctrl["TxtCreateHint"].Text = "包含 $(@($rules.folders).Count) 个子目录，根目录模板：$($rules.project.folderTemplate)"
    }

    if ($rules.project.defaultProjectTypes) {
        $prevPt = $ctrl["CmbProjectType"].Text
        $ctrl["CmbProjectType"].Items.Clear()
        foreach ($pt in @($rules.project.defaultProjectTypes)) {
            $cb = New-Object System.Windows.Controls.ComboBoxItem
            $cb.Content = [string]$pt
            $ctrl["CmbProjectType"].Items.Add($cb) | Out-Null
        }
        if ($prevPt) { $ctrl["CmbProjectType"].Text = $prevPt }
    }

    if ($rules.project.defaultResolutions) {
        $prevRes = $ctrl["CmbRes"].Text
        $ctrl["CmbRes"].Items.Clear()
        foreach ($rs in @($rules.project.defaultResolutions)) {
            $cb = New-Object System.Windows.Controls.ComboBoxItem
            $cb.Content = [string]$rs
            $ctrl["CmbRes"].Items.Add($cb) | Out-Null
        }
        if ($prevRes) { $ctrl["CmbRes"].Text = $prevRes }
    }
}

function Load-RuleManagerUI {
    param(
        # 传预设对象 = 只渲染它的样子（预览，不落盘）；不传 = 渲染当前生效的 rules.json
        $RulesObj = $null,
        [string]$PreviewLabel = ""
    )
    $r = if ($RulesObj) { $RulesObj } else { Get-SpecRules }
    $fmt = $r.formats
    $v1 = Format-SpecVersion -Major 1 -Minor 0 -Mode "major" -Formats $fmt
    $v1Min = Format-SpecVersion -Major 1 -Minor 1 -Mode "minor" -Formats $fmt
    $vf = if ($fmt.finalTag) { [string]$fmt.finalTag } else { "VF" }
    $today = Format-SpecDate -Formats $fmt
    $sd = if ($fmt.seqDigits) { [int]$fmt.seqDigits } else { 2 }
    $cleanSep = ($fmt.cleanEmptySeparators -ne $false)

    $scanDesc = (@((Get-ScanAppsSpec -Rules $r) | ForEach-Object {
        $extList = if ($_.exts -and @($_.exts).Count -gt 0) { @($_.exts) -join "/" } else { [string]$_.ext }
        "$($_.kind)($extList)"
    }) -join ", ")
    $previewBanner = if ($PreviewLabel) {
        "【预览中】这是「$PreviewLabel」的样子，还没有应用。点「应用此预设」才会写入 rules.json。`r`n`r`n"
    } else { "" }
    # 标题直接写清"你正在看谁"，比让用户自己从字段里推断要直观
    if ($ctrl["GrpCurrentScheme"]) {
        $ctrl["GrpCurrentScheme"].Header = if ($PreviewLabel) { "预览：$PreviewLabel（尚未生效）" } else { "当前方案：$($r.schemeName)" }
    }
    $ctrl["TxtRuleSummary"].Text = $previewBanner + @"
方案名称：$($r.schemeName)
根目录模板：$($r.project.folderTemplate)
日期 / 序号：$($fmt.dateFormat) / $sd 位 ($today / $((1).ToString("D$sd")))
版本号体系：$v1 / $v1Min / 终版 $vf
扫描软件：$scanDesc
子目录数量：$(@($r.folders).Count) 个
"@.Trim()

    $ctrl["TxtRuleFoldersPreview"].Text = (@($r.folders) -join "`r`n")

    $ctrl["LstRuleOverview"].Items.Clear()
    foreach ($nr in @($r.namingRules)) {
        $oVal = if ($nr.defaultContent) { [string]$nr.defaultContent } else { "模块" }
        $vars = @{ P = "示例片"; O = $oVal; V = $v1; D = $today; A = "张三"; R = "1080p"; SEQ = ((1).ToString("D$sd")) }
        $dOut = Expand-SpecTemplate -Template ([string]$nr.dir) -Vars $vars -CleanEmptySeparators $cleanSep
        $fOut = (Expand-SpecTemplate -Template ([string]$nr.template) -Vars $vars -CleanEmptySeparators $cleanSep) + ([string]$nr.defaultExt)
        $appsTxt = if ($nr.targetApps) {
            (@($nr.targetApps) | ForEach-Object {
                switch ($_) {
                    "desktop" { "桌面" }
                    "ae_save" { "AE保存" }
                    "ae_output" { "AE输出" }
                    "c4d_save" { "CG保存" }
                    "c4d_render" { "CG渲染" }
                    "blender_save" { "Blender保存" }
                    "blender_render" { "Blender渲染" }
                    default { $_ }
                }
            }) -join " / "
        } else { "通用" }

        $row = [PSCustomObject]@{
            Label = [string]$nr.label
            Apps = $appsTxt
            Dir = $dOut
            Preview = $fOut
        }
        $ctrl["LstRuleOverview"].Items.Add($row) | Out-Null
    }
}

Refresh-RulesBindings
Load-RuleManagerUI
$ctrl["CmbRes"].Text = if ($globalCfg.defaultResolution) { $globalCfg.defaultResolution } else { "1080p" }

$Script:PrefixEditedManually = $false
$Script:IsRefreshing = $false

function Refresh-AllUI {
    $Script:IsRefreshing = $true
    try {
    $cfg = Get-GlobalConfig
    $ctrl["TxtTopAuthor"].Text = $cfg.defaultAuthor
    $ctrl["TxtCreateAuthor"].Text = $cfg.defaultAuthor
    $ctrl["TxtCfgRoot"].Text = $cfg.projectsRoot
    $ctrl["TxtCfgAuthor"].Text = $cfg.defaultAuthor
    $ctrl["TxtProjId"].Text = Get-NextProjectNumber -ProjectsRoot $cfg.projectsRoot
    $curRules = Get-SpecRules
    $ctrl["TxtStartDate"].Text = Format-SpecDate -Formats $curRules.formats

    if ($cfg.lastProjectPath -and (Test-Path -LiteralPath $cfg.lastProjectPath)) {
        $ctrl["TxtActiveProject"].Text = $cfg.lastProjectPath
    } else {
        $ctrl["TxtActiveProject"].Text = "当前无全局激活项目（AE / C4D 新建工程需手动选项目）"
    }

    # Refresh project lists
    $projects = Get-ManagedProjects -ProjectsRoot $cfg.projectsRoot
    # Include lastProjectPath if outside root or nested
    if ($cfg.lastProjectPath -and (Test-Path -LiteralPath $cfg.lastProjectPath)) {
        $exists = $projects | Where-Object { $_.Path -eq $cfg.lastProjectPath }
        if (-not $exists) {
            $meta = Read-Utf8Json -Path (Join-Path $cfg.lastProjectPath ".project_spec.json")
            $leaf = Split-Path -Leaf $cfg.lastProjectPath
            $pObj = [PSCustomObject]@{
                Name = $leaf
                Path = $cfg.lastProjectPath
                FilePrefix = if ($meta -and $meta.filePrefix) { $meta.filePrefix } else { $leaf }
                HasMeta = [bool]$meta
                Meta = $meta
            }
            $projects = @($pObj) + @($projects)
        }
    }

    $ctrl["LstProjects"].Items.Clear()
    $ctrl["CmbTargetProject"].Items.Clear()
    $ctrl["CmbOverviewProject"].Items.Clear()
    $selectedIdx = 0
    $idx = 0
    foreach ($p in $projects) {
        $isActive = ($cfg.lastProjectPath -and $p.Path -eq $cfg.lastProjectPath)
        $row = [PSCustomObject]@{
            ActiveLabel = if ($isActive) { "★ 当前激活" } else { "" }
            Name = $p.Name
            FilePrefix = $p.FilePrefix
            MetaStatus = if ($p.HasMeta) { "已贴门牌" } else { "未贴门牌" }
            Path = $p.Path
        }
        $ctrl["LstProjects"].Items.Add($row) | Out-Null

        $cb = New-Object System.Windows.Controls.ComboBoxItem
        $cb.Content = "$($p.Name)  [$($p.FilePrefix)]"
        $cb.Tag = $p
        $ctrl["CmbTargetProject"].Items.Add($cb) | Out-Null

        $cb2 = New-Object System.Windows.Controls.ComboBoxItem
        $cb2.Content = "$($p.Name)  [$($p.FilePrefix)]"
        $cb2.Tag = $p
        $ctrl["CmbOverviewProject"].Items.Add($cb2) | Out-Null

        if ($p.Path -eq $cfg.lastProjectPath) { $selectedIdx = $idx }
        $idx++
    }
    if ($ctrl["CmbTargetProject"].Items.Count -gt 0) {
        $ctrl["CmbTargetProject"].SelectedIndex = $selectedIdx
        $ctrl["CmbOverviewProject"].SelectedIndex = $selectedIdx
    }

    Update-CreatePreview
    Update-RenamePreview
    Update-PluginStatus
    Refresh-OverviewList
    } finally {
        $Script:IsRefreshing = $false
    }
}

function Refresh-OverviewList {
    param([string]$KeepRelPath = "")
    if (-not $ctrl["LstEngFiles"]) { return }
    $ctrl["LstEngFiles"].Items.Clear()
    $sel = $ctrl["CmbOverviewProject"].SelectedItem
    if (-not $sel -or -not $sel.Tag) { return }
    $proj = $sel.Tag
    $kindItem = $ctrl["CmbKindFilter"].SelectedItem
    $kind = if ($kindItem -and $kindItem.Tag) { [string]$kindItem.Tag } else { "ALL" }
    $starredOnly = [bool]$ctrl["ChkStarredOnly"].IsChecked
    $kw = if ($ctrl["TxtSearchOverview"]) { $ctrl["TxtSearchOverview"].Text.Trim().ToLowerInvariant() } else { "" }
    $files = Get-ProjectEngineeringFiles -ProjectPath $proj.Path -KindFilter $kind -StarredOnly $starredOnly
    $reselect = $null
    foreach ($f in $files) {
        if ($kw) {
            $hay = ($f.FileName + " " + $f.Note + " " + $f.RelPath).ToLowerInvariant()
            if (-not $hay.Contains($kw)) { continue }
        }
        $ctrl["LstEngFiles"].Items.Add($f) | Out-Null
        if ($KeepRelPath -and $f.RelPath -eq $KeepRelPath) { $reselect = $f }
    }
    if ($reselect) { $ctrl["LstEngFiles"].SelectedItem = $reselect }
}

function Update-CreatePreview {
    $cfg = Get-GlobalConfig
    $id = $ctrl["TxtProjId"].Text.Trim()
    $dt = $ctrl["TxtStartDate"].Text.Trim()
    $cl = $ctrl["TxtClientName"].Text.Trim()
    $pn = $ctrl["CmbProjectType"].Text.Trim()
    if (-not $Script:PrefixEditedManually) {
        $ctrl["TxtFilePrefix"].Text = Get-DefaultFilePrefix -ClientName $cl -ProjectName $pn
    }
    $pre = $ctrl["TxtFilePrefix"].Text.Trim()
    $rules = Get-SpecRules
    $fTpl = if ($rules.project.folderTemplate) { [string]$rules.project.folderTemplate } else { "{ID}_{DATE}_{CLIENT}_{PROJECT}" }
    $catDir = if ($ctrl["CmbProjCategory"] -and $ctrl["CmbProjCategory"].Visibility -eq [System.Windows.Visibility]::Visible -and $ctrl["CmbProjCategory"].SelectedItem) { [string]$ctrl["CmbProjCategory"].SelectedItem } else { "" }
    $baseRoot = if ($catDir) { Join-Path $cfg.projectsRoot $catDir } else { $cfg.projectsRoot }
    if ($cl -or $pn) {
        $dirName = Expand-SpecTemplate -Template $fTpl -Vars @{ ID = $id; DATE = $dt; CLIENT = $cl; PROJECT = $pn }
        $aeEx = Build-StandardTarget -ProjectPath "X:" -RuleKey "AE_PROJ" -FilePrefix $pre -ContentName "片头" -VersionTag "V01" -Author "署名" -Resolution "1080p" -OrigExt "" -Rules $rules
        $ctrl["TxtPreviewProjPath"].Text = (Join-Path $baseRoot $dirName) + "  （文件将如：$($aeEx.FileName)）"
    } else {
        $clHint = if ($fTpl -match '\{_CLIENT\}') { "客户(可选)" } else { "客户名称" }
        $dirName = Expand-SpecTemplate -Template $fTpl -Vars @{ ID = $id; DATE = $dt; CLIENT = $clHint; PROJECT = "项目类型" }
        $ctrl["TxtPreviewProjPath"].Text = Join-Path $baseRoot $dirName
    }
}

function Get-SelectedRenameTarget {
    $selProj = $ctrl["CmbTargetProject"].SelectedItem
    if (-not $selProj) { return $null }
    $proj = $selProj.Tag
    $selRule = $ctrl["CmbRuleType"].SelectedItem
    if (-not $selRule) { return $null }
    $ruleKey = $selRule.Tag
    $prefix = $ctrl["TxtRenamePrefix"].Text.Trim()
    $content = $ctrl["TxtContentName"].Text.Trim()
    $ver = $ctrl["TxtVersion"].Text.Trim()
    $res = $ctrl["CmbRes"].Text.Trim()
    $author = $ctrl["TxtTopAuthor"].Text.Trim()
    $ext = ""
    if ($ctrl["LstDroppedFiles"].Items.Count -gt 0) {
        $firstFile = $ctrl["LstDroppedFiles"].Items[0].ToString()
        $ext = [System.IO.Path]::GetExtension($firstFile)
    }
    return (Build-StandardTarget -ProjectPath $proj.Path -RuleKey $ruleKey -FilePrefix $prefix -ContentName $content -VersionTag $ver -Author $author -Resolution $res -OrigExt $ext)
}

function Update-RenamePreview {
    $t = Get-SelectedRenameTarget
    if ($t) {
        $ctrl["TxtRenamePreview"].Text = $t.FullPath
    } else {
        $ctrl["TxtRenamePreview"].Text = "请先在【1. 新建 / 关联项目】里创建或关联至少一个项目"
    }
}

function Update-PluginStatus {
    $sb = New-Object System.Text.StringBuilder
    $aeTargets = Find-AfterEffectsTargets -ToolRoot $Script:ToolRoot
    if (@($aeTargets).Count -eq 0) {
        [void]$sb.AppendLine("[未检测到] 本机未发现 After Effects 安装目录")
    } else {
        foreach ($t in $aeTargets) {
            $state = if (-not $t.Installed) { "[未安装]" } elseif ($t.UpToDate) { "[已安装·最新]" } else { "[已安装·需更新]" }
            [void]$sb.AppendLine("$state AE 面板 ($($t.Name)): $($t.TargetFile)")
        }
    }
    $c4dTargets = Find-Cinema4DTargets -ToolRoot $Script:ToolRoot
    if (@($c4dTargets).Count -eq 0) {
        [void]$sb.AppendLine("[未检测到] 本机未发现 C4D (2023+) 配置或安装目录")
    } else {
        foreach ($t in $c4dTargets) {
            $state = if (-not $t.Installed) { "[未安装]" } elseif ($t.UpToDate) { "[已安装·最新]" } else { "[已安装·需更新]" }
            [void]$sb.AppendLine("$state C4D 插件 ($($t.Name)): $($t.TargetFile)")
        }
    }
    $blenderTargets = Find-BlenderTargets -ToolRoot $Script:ToolRoot
    if (@($blenderTargets).Count -eq 0) {
        [void]$sb.AppendLine("[未检测到] 本机未发现 Blender 配置或安装目录")
    } else {
        foreach ($t in $blenderTargets) {
            $state = if (-not $t.Installed) { "[未安装]" } elseif ($t.UpToDate) { "[已安装·最新]" } else { "[已安装·需更新]" }
            [void]$sb.AppendLine("$state Blender 插件 ($($t.Name)): $($t.TargetFile)")
        }
    }
    $ctrl["TxtPluginStatus"].Text = $sb.ToString().TrimEnd()
}

# Events
$ctrl["BtnSaveTopAuthor"].Add_Click({
    $cfg = Get-GlobalConfig
    $cfg.defaultAuthor = $ctrl["TxtTopAuthor"].Text.Trim()
    Save-GlobalConfig -Config $cfg
    $ctrl["TxtCreateAuthor"].Text = $cfg.defaultAuthor
    $ctrl["TxtCfgAuthor"].Text = $cfg.defaultAuthor
    $ctrl["TxtStatus"].Text = "已更新默认制作人署名为：$($cfg.defaultAuthor)"
    Update-RenamePreview
})

$ctrl["BtnOpenActiveDir"].Add_Click({
    $cfg = Get-GlobalConfig
    if ($cfg.lastProjectPath -and (Test-Path -LiteralPath $cfg.lastProjectPath)) {
        Start-Process explorer.exe $cfg.lastProjectPath
    } else {
        [System.Windows.MessageBox]::Show("当前尚未选定有效项目目录。", "提示")
    }
})

$ctrl["CmbProjCategory"].Add_SelectionChanged({ $window.Dispatcher.BeginInvoke([action]{ Update-CreatePreview }) | Out-Null })
$ctrl["TxtClientName"].Add_TextChanged({ Update-CreatePreview })
$ctrl["CmbProjectType"].Add_KeyUp({ Update-CreatePreview })
$ctrl["CmbProjectType"].Add_SelectionChanged({ $window.Dispatcher.BeginInvoke([action]{ Update-CreatePreview }) | Out-Null })
$ctrl["TxtProjId"].Add_TextChanged({ Update-CreatePreview })
$ctrl["TxtStartDate"].Add_TextChanged({ Update-CreatePreview })
$ctrl["TxtFilePrefix"].Add_KeyUp({ $Script:PrefixEditedManually = $true })

$ctrl["BtnRefreshId"].Add_Click({
    $cfg = Get-GlobalConfig
    $ctrl["TxtProjId"].Text = Get-NextProjectNumber -ProjectsRoot $cfg.projectsRoot
    Update-CreatePreview
})

$ctrl["BtnCreateProject"].Add_Click({
    try {
        $cfg = Get-GlobalConfig
        $Script:PrefixEditedManually = $false
        $catDir = if ($ctrl["CmbProjCategory"] -and $ctrl["CmbProjCategory"].Visibility -eq [System.Windows.Visibility]::Visible -and $ctrl["CmbProjCategory"].SelectedItem) { [string]$ctrl["CmbProjCategory"].SelectedItem } else { "" }
        $newPath = New-StandardProject `
            -ProjectsRoot $cfg.projectsRoot `
            -ProjectId $ctrl["TxtProjId"].Text.Trim() `
            -StartDate $ctrl["TxtStartDate"].Text.Trim() `
            -ClientName $ctrl["TxtClientName"].Text.Trim() `
            -ProjectName $ctrl["CmbProjectType"].Text.Trim() `
            -FilePrefix $ctrl["TxtFilePrefix"].Text.Trim() `
            -Author $ctrl["TxtCreateAuthor"].Text.Trim() `
            -Category $catDir
        $ctrl["TxtClientName"].Text = ""
        $ctrl["CmbProjectType"].Text = ""
        Refresh-AllUI
        $ctrl["TxtStatus"].Text = "成功创建项目：$newPath"
        $ans = [System.Windows.MessageBox]::Show("项目创建成功！`n$newPath`n`n是否立即打开该项目文件夹？", "创建成功", "YesNo", "Information")
        if ($ans -eq "Yes") { Start-Process explorer.exe $newPath }
    } catch {
        [System.Windows.MessageBox]::Show($_.Exception.Message, "创建失败", "OK", "Warning")
    }
})

$ctrl["BtnLinkExisting"].Add_Click({
    $fbd = New-Object System.Windows.Forms.FolderBrowserDialog
    $fbd.Description = "请选择要关联的已有项目根文件夹（绝不修改原文件，只放置门牌配置）"
    $cfg = Get-GlobalConfig
    if (Test-Path -LiteralPath $cfg.projectsRoot) { $fbd.SelectedPath = $cfg.projectsRoot }
    if ($fbd.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
        $selPath = $fbd.SelectedPath
        $leaf = Split-Path -Leaf $selPath
        $suggested = $leaf
        if ($leaf -match '^P\d+_\d+_([^_]+)_(.+)$') {
            $suggested = Get-DefaultFilePrefix -ClientName $Matches[1] -ProjectName $Matches[2]
        } elseif ($leaf -match '^\d{6,8}_([^_]+)_(.+)$') {
            $suggested = Get-DefaultFilePrefix -ClientName $Matches[1] -ProjectName $Matches[2]
        } elseif ($leaf -match '^\d{6,8}_(.+)$') {
            $suggested = $Matches[1]
        }
        $inputPrefix = [Microsoft.VisualBasic.Interaction]::InputBox("请确认该项目用于文件命名的简称前缀（可随时修改）：", "设置文件名前缀", $suggested)
        if ($inputPrefix) {
            Link-ExistingProject -ProjectPath $selPath -FilePrefix $inputPrefix -Author $ctrl["TxtTopAuthor"].Text.Trim() | Out-Null
            Refresh-AllUI
            $ctrl["TxtStatus"].Text = "已关联项目并设为当前激活项目：$selPath"
        }
    }
})

$ctrl["BtnSetSelectedActive"].Add_Click({
    $item = $ctrl["LstProjects"].SelectedItem
    if (-not $item) { return }
    $cfg = Get-GlobalConfig
    $cfg.lastProjectPath = $item.Path
    Save-GlobalConfig -Config $cfg
    Refresh-AllUI
    $ctrl["TxtStatus"].Text = "当前激活项目已切换为：$($item.Path)"
})

$ctrl["LstProjects"].Add_MouseDoubleClick({
    $item = $ctrl["LstProjects"].SelectedItem
    if (-not $item) { return }
    $cfg = Get-GlobalConfig
    $cfg.lastProjectPath = $item.Path
    Save-GlobalConfig -Config $cfg
    Refresh-AllUI
    $ctrl["TxtStatus"].Text = "已激活项目：$($item.Name)"
})

function Clear-ActiveProject {
    $cfg = Get-GlobalConfig
    $cfg.lastProjectPath = ""
    Save-GlobalConfig -Config $cfg
    Refresh-AllUI
    $ctrl["TxtStatus"].Text = "已取消全局激活项目（AE / C4D 已归档工程仍自动识别，新建工程需手动选项目）"
}

$ctrl["BtnDeactivateTop"].Add_Click({ Clear-ActiveProject })
$ctrl["BtnClearActive"].Add_Click({ Clear-ActiveProject })
$ctrl["BtnRefreshProjects"].Add_Click({ Refresh-AllUI })

# Tab 2: Overview & Bookmarks events
$ctrl["CmbOverviewProject"].Add_SelectionChanged({
    Refresh-OverviewList
})
$ctrl["CmbKindFilter"].Add_SelectionChanged({ $window.Dispatcher.BeginInvoke([action]{ Refresh-OverviewList }) | Out-Null })
$ctrl["TxtSearchOverview"].Add_TextChanged({ Refresh-OverviewList })
$ctrl["ChkStarredOnly"].Add_Click({ Refresh-OverviewList })
$ctrl["BtnScanOverview"].Add_Click({ Refresh-OverviewList })

$ctrl["LstEngFiles"].Add_SelectionChanged({
    $item = $ctrl["LstEngFiles"].SelectedItem
    if ($item) {
        $ctrl["TxtSelectedNote"].Text = $item.Note
    }
})

function Update-SelectedFileBookmark {
    param([string]$NewStar, [bool]$KeepExistingStar = $false)
    $selProj = $ctrl["CmbOverviewProject"].SelectedItem
    $item = $ctrl["LstEngFiles"].SelectedItem
    if (-not $selProj -or -not $item) {
        [System.Windows.MessageBox]::Show("请先在上方列表中选中一个工程文件。", "提示")
        return
    }
    $starVal = if ($KeepExistingStar) { $item.Star } else { $NewStar }
    $noteVal = $ctrl["TxtSelectedNote"].Text
    Set-ProjectFileNote -ProjectPath $selProj.Tag.Path -RelPath $item.RelPath -Kind $item.Kind -Star $starVal -Note $noteVal
    Refresh-OverviewList -KeepRelPath $item.RelPath
    $ctrl["TxtStatus"].Text = "已更新工程标注与备注：$($item.FileName)"
}

$ctrl["BtnStarMain"].Add_Click({ Update-SelectedFileBookmark -NewStar "main" })
$ctrl["BtnStarKey"].Add_Click({ Update-SelectedFileBookmark -NewStar "key" })
$ctrl["BtnStarTest"].Add_Click({ Update-SelectedFileBookmark -NewStar "test" })
$ctrl["BtnStarClear"].Add_Click({ Update-SelectedFileBookmark -NewStar "" })
$ctrl["BtnSaveFileNote"].Add_Click({ Update-SelectedFileBookmark -KeepExistingStar $true })

$ctrl["BtnOpenEngFile"].Add_Click({
    $item = $ctrl["LstEngFiles"].SelectedItem
    if (-not $item) {
        [System.Windows.MessageBox]::Show("请先在列表中选中要打开的工程文件。", "提示")
        return
    }
    if (Test-Path -LiteralPath $item.FullPath) {
        Start-Process -FilePath $item.FullPath
        $ctrl["TxtStatus"].Text = "正在启动打开：$($item.FileName)"
    } else {
        [System.Windows.MessageBox]::Show("文件不存在：$($item.FullPath)", "提示")
    }
})

$ctrl["BtnOpenMemoTxt"].Add_Click({
    $selProj = $ctrl["CmbOverviewProject"].SelectedItem
    if (-not $selProj) { return }
    $memoPath = Join-Path $selProj.Tag.Path "工程备忘.txt"
    if (-not (Test-Path -LiteralPath $memoPath)) {
        $notes = Get-ProjectNotes -ProjectPath $selProj.Tag.Path
        Save-ProjectNotes -ProjectPath $selProj.Tag.Path -NotesObj $notes
    }
    Start-Process notepad.exe $memoPath
})

# Tab 3 events
$ctrl["CmbTargetProject"].Add_SelectionChanged({
    $sel = $ctrl["CmbTargetProject"].SelectedItem
    if ($sel -and $sel.Tag) {
        $ctrl["TxtRenamePrefix"].Text = $sel.Tag.FilePrefix
    }
    Update-RenamePreview
})
$ctrl["CmbRuleType"].Add_SelectionChanged({ Update-RenamePreview })
$ctrl["TxtRenamePrefix"].Add_TextChanged({ Update-RenamePreview })
$ctrl["TxtContentName"].Add_TextChanged({ Update-RenamePreview })
$ctrl["TxtVersion"].Add_TextChanged({ Update-RenamePreview })
$ctrl["CmbRes"].Add_KeyUp({ Update-RenamePreview })
$ctrl["CmbRes"].Add_SelectionChanged({ $window.Dispatcher.BeginInvoke([action]{ Update-RenamePreview }) | Out-Null })

$ctrl["BtnVerV01"].Add_Click({ $ctrl["TxtVersion"].Text = [string]$ctrl["BtnVerV01"].Content })
$ctrl["BtnVerV02"].Add_Click({ $ctrl["TxtVersion"].Text = [string]$ctrl["BtnVerV02"].Content })
$ctrl["BtnVerVF"].Add_Click({ $ctrl["TxtVersion"].Text = [string]$ctrl["BtnVerVF"].Content })

$dropHandler = {
    param($sender, $e)
    if ($e.Data.GetDataPresent([Windows.DataFormats]::FileDrop)) {
        $files = $e.Data.GetData([Windows.DataFormats]::FileDrop)
        foreach ($f in $files) {
            if (Test-Path -LiteralPath $f -PathType Leaf) {
                if (-not $ctrl["LstDroppedFiles"].Items.Contains($f)) {
                    $ctrl["LstDroppedFiles"].Items.Add($f) | Out-Null
                }
            }
        }
        Update-RenamePreview
    }
}
$ctrl["DropZone"].Add_Drop($dropHandler)
$ctrl["LstDroppedFiles"].Add_Drop($dropHandler)

$ctrl["BtnClearDrop"].Add_Click({
    $ctrl["LstDroppedFiles"].Items.Clear()
    Update-RenamePreview
})

$ctrl["BtnCopyFileName"].Add_Click({
    $t = Get-SelectedRenameTarget
    if (-not $t) { return }
    [System.Windows.Clipboard]::SetText($t.FileName)
    $ctrl["TxtStatus"].Text = "已复制规范文件名：$($t.FileName)"
})

$ctrl["BtnCopyDirPath"].Add_Click({
    $t = Get-SelectedRenameTarget
    if (-not $t) { return }
    if (-not (Test-Path -LiteralPath $t.TargetDir)) {
        New-Item -ItemType Directory -Path $t.TargetDir -Force | Out-Null
    }
    [System.Windows.Clipboard]::SetText($t.TargetDir)
    $ctrl["TxtStatus"].Text = "已复制目标文件夹路径：$($t.TargetDir)"
})

$ctrl["BtnOpenRuleDir"].Add_Click({
    $t = Get-SelectedRenameTarget
    if (-not $t) { return }
    if (-not (Test-Path -LiteralPath $t.TargetDir)) {
        New-Item -ItemType Directory -Path $t.TargetDir -Force | Out-Null
    }
    Start-Process explorer.exe $t.TargetDir
})

$ctrl["BtnExecMove"].Add_Click({
    if ($ctrl["LstDroppedFiles"].Items.Count -eq 0) {
        [System.Windows.MessageBox]::Show("请先将需要改名归档的文件拖入列表框中。", "提示")
        return
    }
    $selProj = $ctrl["CmbTargetProject"].SelectedItem
    $selRule = $ctrl["CmbRuleType"].SelectedItem
    if (-not $selProj -or -not $selRule) { return }

    $proj = $selProj.Tag
    $ruleKey = $selRule.Tag
    $prefix = $ctrl["TxtRenamePrefix"].Text.Trim()
    $content = $ctrl["TxtContentName"].Text.Trim()
    $ver = $ctrl["TxtVersion"].Text.Trim()
    $res = $ctrl["CmbRes"].Text.Trim()
    $author = $ctrl["TxtTopAuthor"].Text.Trim()

    $movedCount = 0
    $items = @($ctrl["LstDroppedFiles"].Items)
    foreach ($src in $items) {
        if (-not (Test-Path -LiteralPath $src)) { continue }
        $ext = [System.IO.Path]::GetExtension($src)
        $t = Build-StandardTarget -ProjectPath $proj.Path -RuleKey $ruleKey -FilePrefix $prefix -ContentName $content -VersionTag $ver -Author $author -Resolution $res -OrigExt $ext
        if (-not (Test-Path -LiteralPath $t.TargetDir)) {
            New-Item -ItemType Directory -Path $t.TargetDir -Force | Out-Null
        }
        $dest = $t.FullPath
        $n = 1
        while (Test-Path -LiteralPath $dest) {
            $base = [System.IO.Path]::GetFileNameWithoutExtension($t.FileName)
            $dest = Join-Path $t.TargetDir ("{0}_{1:D2}{2}" -f $base, $n, $ext)
            $n++
        }
        if ($ctrl["ChkKeepOriginal"].IsChecked) {
            Copy-Item -LiteralPath $src -Destination $dest
        } else {
            Move-Item -LiteralPath $src -Destination $dest
        }
        $movedCount++
    }
    $ctrl["LstDroppedFiles"].Items.Clear()
    Update-RenamePreview
    $ctrl["TxtStatus"].Text = "已完成 $movedCount 个文件的规范改名与归档。"
    [System.Windows.MessageBox]::Show("已成功处理 $movedCount 个文件！", "完成", "OK", "Information")
})

# Tab 3 events
$ctrl["BtnBrowseRoot"].Add_Click({
    $fbd = New-Object System.Windows.Forms.FolderBrowserDialog
    $fbd.SelectedPath = $ctrl["TxtCfgRoot"].Text
    if ($fbd.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
        $ctrl["TxtCfgRoot"].Text = $fbd.SelectedPath
    }
})

$ctrl["BtnSaveSettings"].Add_Click({
    $cfg = Get-GlobalConfig
    $cfg.projectsRoot = $ctrl["TxtCfgRoot"].Text.Trim()
    $cfg.defaultAuthor = $ctrl["TxtCfgAuthor"].Text.Trim()
    Save-GlobalConfig -Config $cfg
    Refresh-AllUI
    $ctrl["TxtStatus"].Text = "全局设置已保存。"
})

$ctrl["BtnCreateShortcut"].Add_Click({
    $lnkPath = New-ProjectSpecDesktopShortcut -ToolRoot $Script:ToolRoot
    $ctrl["TxtStatus"].Text = "桌面快捷方式已创建：$lnkPath"
    [System.Windows.MessageBox]::Show("已在桌面创建快捷方式：项目规范助手", "完成")
})

$ctrl["BtnRefreshPlugins"].Add_Click({
    Update-PluginStatus
    $ctrl["TxtStatus"].Text = "已刷新本机 AE / C4D / Blender 插件状态。"
})

$ctrl["BtnInstallPlugins"].Add_Click({
    Save-ToolRootMarker -ToolRoot $Script:ToolRoot
    $aeTargets = Find-AfterEffectsTargets -ToolRoot $Script:ToolRoot
    $c4dTargets = Find-Cinema4DTargets -ToolRoot $Script:ToolRoot
    $blenderTargets = Find-BlenderTargets -ToolRoot $Script:ToolRoot
    $needAdmin = (@($aeTargets) + @($c4dTargets) + @($blenderTargets) | Where-Object { $_.NeedsAdmin }).Count -gt 0
    if ($needAdmin -and -not (Test-IsAdministrator)) {
        $installer = Join-Path $Script:ToolRoot "install.ps1"
        if (Test-Path -LiteralPath $installer) {
            try {
                $argList = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$installer`"", "-NoPause", "-SkipShortcut", "-NoElevate", "-ToolRoot", "`"$($Script:ToolRoot)`"")
                $proc = Start-Process -FilePath "powershell.exe" -ArgumentList $argList -Verb RunAs -Wait -PassThru
                Update-PluginStatus
                if ($proc.ExitCode -eq 0) {
                    $ctrl["TxtStatus"].Text = "已完成 AE / C4D / Blender 插件一键安装与更新。"
                    [System.Windows.MessageBox]::Show("已完成 AE / C4D / Blender 插件安装与更新！", "完成", "OK", "Information")
                } else {
                    $ctrl["TxtStatus"].Text = "插件安装进程返回代码：$($proc.ExitCode)"
                }
                return
            } catch {
                [System.Windows.MessageBox]::Show("已取消管理员授权，将继续安装无需管理员权限的插件。", "提示", "OK", "Warning")
            }
        }
    }
    $report = Install-ProjectSpecPlugins -ToolRoot $Script:ToolRoot -AeTargets $aeTargets -C4dTargets $c4dTargets -BlenderTargets $blenderTargets
    Update-PluginStatus
    $okCount = @($report | Where-Object { $_.Status -eq "ok" }).Count
    $adminCount = @($report | Where-Object { $_.Status -eq "needs_admin" }).Count
    $errCount = @($report | Where-Object { $_.Status -eq "error" }).Count
    $summary = "已成功安装/更新 $okCount 个插件。"
    if ($adminCount -gt 0) { $summary += "`n有 $adminCount 个插件需要管理员权限（请右键以管理员身份运行《一键安装部署.bat》）。" }
    if ($errCount -gt 0) { $summary += "`n有 $errCount 个插件安装失败。" }
    $ctrl["TxtStatus"].Text = "插件同步完成：成功 $okCount，需权限 $adminCount，失败 $errCount"
    [System.Windows.MessageBox]::Show($summary, "插件安装结果")
})

# Tab 5: AI Spec Center events
$ctrl["BtnCopyAiPrompt"].Add_Click({
    $prompt = Get-AiRuleArchitectPrompt -ToolRoot $Script:ToolRoot
    [System.Windows.Clipboard]::SetText($prompt)
    $ctrl["TxtStatus"].Text = "已复制 AI 规范架构师引导指令（含 Skill 与 Schema），直接粘贴给本机 AI 工具即可。"
    [System.Windows.MessageBox]::Show("已复制 AI 规范生成指令到剪贴板！`n`n你可以直接粘贴给本机 AI 工具（Antigravity / Cursor / Claude Code 等）：`n• AI 会先帮你梳理/设计属于你自己的项目文件夹结构和命名体系；`n• 确认满意后，AI 会自动生成《项目规范手册.md》与 rules.json，让本工具适配你的习惯。`n`n完成后回来点一下「重新加载规范」即可。", "已复制", "OK", "Information")
})

$ctrl["BtnOpenManual"].Add_Click({
    $manualPath = Join-Path $Script:ToolRoot "项目规范手册.md"
    if (-not (Test-Path -LiteralPath $manualPath)) {
        $md = New-SpecManualMarkdown -ToolRoot $Script:ToolRoot
        Write-Utf8NoBom -Path $manualPath -Text $md
    }
    Start-Process -FilePath $manualPath
    $ctrl["TxtStatus"].Text = "已打开项目规范手册：$manualPath"
})

$ctrl["BtnOpenRulesFile"].Add_Click({
    $rp = Get-SpecRulesPath -ToolRoot $Script:ToolRoot
    if (-not (Test-Path -LiteralPath $rp)) { Initialize-ToolRules -ToolRoot $Script:ToolRoot | Out-Null }
    Start-Process -FilePath $rp
    $ctrl["TxtStatus"].Text = "已打开配置文件：$rp"
})

$ctrl["BtnReloadRules"].Add_Click({
    Load-RuleManagerUI
    Refresh-RulesBindings
    Refresh-AllUI
    $ctrl["TxtStatus"].Text = "已从 rules.json 重新加载规范，桌面端已即时同步。"
})

# 只切换下拉 = 只换预览，不改文件。放心在几个预设之间来回看，看清了再点应用。
$ctrl["CmbRulePresets"].Add_SelectionChanged({
    $sel = $ctrl["CmbRulePresets"].SelectedItem
    if (-not $sel) { return }
    if ($sel.Tag -is [string] -and $sel.Tag -eq "CURRENT") {
        Load-RuleManagerUI
        if ($ctrl["BtnApplyPreset"]) { $ctrl["BtnApplyPreset"].IsEnabled = $false }
        $ctrl["TxtStatus"].Text = "正在显示当前已生效的方案。"
    } else {
        if (-not $sel.Tag) { return }
        $label = if ($sel.Tag.schemeName) { [string]$sel.Tag.schemeName } else { [string]$sel.Content }
        Load-RuleManagerUI -RulesObj $sel.Tag -PreviewLabel $label
        if ($ctrl["BtnApplyPreset"]) { $ctrl["BtnApplyPreset"].IsEnabled = $true }
        $ctrl["TxtStatus"].Text = "正在预览预设【$label】——右侧只是样子，还没有生效。"
    }
})

$ctrl["BtnApplyPreset"].Add_Click({
    $sel = $ctrl["CmbRulePresets"].SelectedItem
    if (-not $sel) { return }
    if ($sel.Tag -is [string] -and $sel.Tag -eq "CURRENT") {
        $ctrl["TxtStatus"].Text = "现在显示的就是已生效的方案，不需要应用。"
        return
    }
    if (-not $sel.Tag) { return }
    $ans = [System.Windows.MessageBox]::Show(
        "确定把当前规范切换为【$($sel.Content)】吗？`r`n`r`n当前规则会先备份为 rules.backup.json，点「撤销切换」可以退回。",
        "切换预设规范", "YesNo", "Question")
    if ($ans -eq "Yes") {
        $rulesPath = Get-SpecRulesPath -ToolRoot $Script:ToolRoot
        if (Test-Path -LiteralPath $rulesPath) {
            Copy-Item -LiteralPath $rulesPath -Destination (Join-Path $Script:ToolRoot "rules.backup.json") -Force
        }
        $copy = ($sel.Tag | ConvertTo-Json -Depth 8 | ConvertFrom-Json)
        Save-SpecRules -RulesObj $copy -ToolRoot $Script:ToolRoot
        Load-RuleManagerUI
        Refresh-RulesBindings
        Refresh-AllUI
        $ctrl["CmbRulePresets"].SelectedIndex = 0
        $ctrl["TxtStatus"].Text = "已切换到预设【$($sel.Content)】，并已备份切换前的规范（可点「撤销切换」退回）。"
    }
})

$ctrl["BtnUndoPreset"].Add_Click({
    $backupPath = Join-Path $Script:ToolRoot "rules.backup.json"
    if (-not (Test-Path -LiteralPath $backupPath)) {
        $ctrl["TxtStatus"].Text = "没有可撤销的记录（还没切换过预设）。"
        return
    }
    $ans = [System.Windows.MessageBox]::Show(
        "恢复到上一次切换前的规范吗？当前配置会被覆盖。", "撤销切换", "YesNo", "Question")
    if ($ans -eq "Yes") {
        Copy-Item -LiteralPath $backupPath -Destination (Get-SpecRulesPath -ToolRoot $Script:ToolRoot) -Force
        Load-RuleManagerUI
        Refresh-RulesBindings
        Refresh-AllUI
        $ctrl["CmbRulePresets"].SelectedIndex = 0
        $ctrl["TxtStatus"].Text = "已撤销，恢复到切换前的规范。"
    }
})

$ctrl["BtnImportRules"].Add_Click({
    $ofd = New-Object System.Windows.Forms.OpenFileDialog
    $ofd.Filter = "JSON 规范文件 (*.json)|*.json"
    $ofd.Title = "导入规范模板 (rules.json)"
    if ($ofd.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
        try {
            $imp = Read-Utf8Json -Path $ofd.FileName
            if (-not $imp -or (-not $imp.folders -and -not $imp.namingRules)) {
                throw "所选文件不是有效的 ProjectSpecTool 规范模板。"
            }
            Save-SpecRules -RulesObj $imp -ToolRoot $Script:ToolRoot
            Load-RuleManagerUI
            Refresh-RulesBindings
            Refresh-AllUI
            $ctrl["TxtStatus"].Text = "已导入规范方案：$($ofd.FileName)"
            [System.Windows.MessageBox]::Show("导入成功！规范已生效。", "导入完成", "OK", "Information")
        } catch {
            [System.Windows.MessageBox]::Show($_.Exception.Message, "导入失败", "OK", "Warning")
        }
    }
})

$ctrl["BtnExportRules"].Add_Click({
    $sfd = New-Object System.Windows.Forms.SaveFileDialog
    $sfd.Filter = "JSON 规范文件 (*.json)|*.json"
    $sfd.FileName = "rules.json"
    $sfd.Title = "导出当前规范模板以分享给团队"
    if ($sfd.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
        $cur = Get-SpecRules -ToolRoot $Script:ToolRoot
        Write-Utf8NoBom -Path $sfd.FileName -Text ($cur | ConvertTo-Json -Depth 8)
        $ctrl["TxtStatus"].Text = "已导出规范方案到：$($sfd.FileName)"
    }
})

$ctrl["BtnResetRules"].Add_Click({
    $ans = [System.Windows.MessageBox]::Show("确定要将目录树与命名规则恢复为出厂默认规范吗？`r`n`r`n当前规则会先备份为 rules.backup.json。", "恢复默认规范", "YesNo", "Question")
    if ($ans -eq "Yes") {
        $rulesPath = Get-SpecRulesPath -ToolRoot $Script:ToolRoot
        if (Test-Path -LiteralPath $rulesPath) {
            Copy-Item -LiteralPath $rulesPath -Destination (Join-Path $Script:ToolRoot "rules.backup.json") -Force
        }
        Reset-SpecRules -ToolRoot $Script:ToolRoot | Out-Null
        Load-RuleManagerUI
        Refresh-RulesBindings
        Refresh-AllUI
        $ctrl["CmbRulePresets"].SelectedIndex = 0
        $ctrl["TxtStatus"].Text = "已恢复默认规范模板（原规则已备份，可点「撤销切换」退回）。"
    }
})

Refresh-AllUI
if ($StartTab -ge 0 -and $StartTab -lt $ctrl["MainTabs"].Items.Count) {
    $ctrl["MainTabs"].SelectedIndex = $StartTab
}
$window.ShowDialog() | Out-Null
