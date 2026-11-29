# ProjectSpecTool.ps1 - Windows WPF GUI for Video Post-Production Naming & Scaffolding
param(
    [int]$StartTab = 0,
    [switch]$VerifyOnly,
    # 仅用于出图/排错：把第 1 页和第 5 页渲染成 PNG 到指定目录后退出，不弹窗
    [string]$CaptureDir = ""
)

Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName PresentationCore
Add-Type -AssemblyName WindowsBase
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName Microsoft.VisualBasic

. (Join-Path $PSScriptRoot "core\ProjectSpecCore.ps1")
Save-ToolRootMarker

$globalCfg = Get-GlobalConfig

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
        Height="760" Width="1040" MinHeight="660" MinWidth="900"
        WindowStartupLocation="CenterScreen"
        Background="#F1F5F9" FontFamily="Microsoft YaHei UI" FontSize="13">
    <Window.Resources>
        <!-- 现代圆角按钮：显式覆盖内部 Border 的 TextElement.Foreground，确保禁用态是清晰的深灰字配浅灰底 -->
        <Style x:Key="BaseBtn" TargetType="Button">
            <Setter Property="Padding" Value="14,7"/>
            <Setter Property="Margin" Value="0"/>
            <Setter Property="BorderThickness" Value="0"/>
            <Setter Property="Cursor" Value="Hand"/>
            <Setter Property="FontSize" Value="12.5"/>
            <Setter Property="FontWeight" Value="Medium"/>
            <Setter Property="Template">
                <Setter.Value>
                    <ControlTemplate TargetType="Button">
                        <Border x:Name="bd"
                                Background="{TemplateBinding Background}"
                                BorderBrush="{TemplateBinding BorderBrush}"
                                BorderThickness="{TemplateBinding BorderThickness}"
                                CornerRadius="6"
                                Padding="{TemplateBinding Padding}">
                            <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
                        </Border>
                        <ControlTemplate.Triggers>
                            <Trigger Property="IsMouseOver" Value="True">
                                <Setter TargetName="bd" Property="Opacity" Value="0.88"/>
                            </Trigger>
                            <Trigger Property="IsPressed" Value="True">
                                <Setter TargetName="bd" Property="Opacity" Value="0.74"/>
                            </Trigger>
                            <Trigger Property="IsEnabled" Value="False">
                                <Setter TargetName="bd" Property="Background" Value="#E2E8F0"/>
                                <Setter TargetName="bd" Property="BorderBrush" Value="#CBD5E1"/>
                                <Setter TargetName="bd" Property="TextElement.Foreground" Value="#64748B"/>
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
            <Setter Property="Padding" Value="12,6"/>
            <Setter Property="Background" Value="#F8FAFC"/>
            <Setter Property="Foreground" Value="#1E293B"/>
            <Setter Property="BorderBrush" Value="#CBD5E1"/>
            <Setter Property="BorderThickness" Value="1"/>
        </Style>
        <Style x:Key="GreenBtn" TargetType="Button" BasedOn="{StaticResource BaseBtn}">
            <Setter Property="Background" Value="#16A34A"/>
            <Setter Property="Foreground" Value="White"/>
        </Style>

        <!-- 现代圆角输入框 -->
        <Style TargetType="TextBox">
            <Setter Property="Padding" Value="8,4"/>
            <Setter Property="MinHeight" Value="30"/>
            <Setter Property="VerticalContentAlignment" Value="Center"/>
            <Setter Property="Background" Value="White"/>
            <Setter Property="Foreground" Value="#0F172A"/>
            <Setter Property="BorderBrush" Value="#CBD5E1"/>
            <Setter Property="BorderThickness" Value="1"/>
            <Setter Property="Template">
                <Setter.Value>
                    <ControlTemplate TargetType="TextBox">
                        <Border x:Name="tbBd"
                                Background="{TemplateBinding Background}"
                                BorderBrush="{TemplateBinding BorderBrush}"
                                BorderThickness="{TemplateBinding BorderThickness}"
                                CornerRadius="6">
                            <ScrollViewer x:Name="PART_ContentHost" Margin="1"/>
                        </Border>
                        <ControlTemplate.Triggers>
                            <Trigger Property="IsKeyboardFocusWithin" Value="True">
                                <Setter TargetName="tbBd" Property="BorderBrush" Value="#2563EB"/>
                            </Trigger>
                            <Trigger Property="IsReadOnly" Value="True">
                                <Setter TargetName="tbBd" Property="Background" Value="#F8FAFC"/>
                            </Trigger>
                        </ControlTemplate.Triggers>
                    </ControlTemplate>
                </Setter.Value>
            </Setter>
        </Style>

        <Style TargetType="ComboBox">
            <Setter Property="Padding" Value="8,4"/>
            <Setter Property="MinHeight" Value="30"/>
            <Setter Property="VerticalContentAlignment" Value="Center"/>
        </Style>

        <!-- 列表表头去掉老式 Win7/Vista 金属渐变，改用干净浅灰扁平表头 -->
        <Style TargetType="GridViewColumnHeader">
            <Setter Property="Background" Value="#F8FAFC"/>
            <Setter Property="Foreground" Value="#475569"/>
            <Setter Property="FontWeight" Value="SemiBold"/>
            <Setter Property="FontSize" Value="12"/>
            <Setter Property="Padding" Value="8,6"/>
            <Setter Property="HorizontalContentAlignment" Value="Left"/>
            <Setter Property="BorderBrush" Value="#E2E8F0"/>
            <Setter Property="BorderThickness" Value="0,0,1,1"/>
        </Style>
        <Style TargetType="ListViewItem">
            <Setter Property="Padding" Value="4,5"/>
            <Setter Property="Foreground" Value="#1E293B"/>
        </Style>

        <!-- 左侧导航按钮样式（垂直排列，永不折行跳行） -->
        <Style x:Key="NavItemStyle" TargetType="RadioButton">
            <Setter Property="Foreground" Value="#94A3B8"/>
            <Setter Property="Background" Value="Transparent"/>
            <Setter Property="FontSize" Value="13"/>
            <Setter Property="FontWeight" Value="Medium"/>
            <Setter Property="Margin" Value="10,3"/>
            <Setter Property="Cursor" Value="Hand"/>
            <Setter Property="Template">
                <Setter.Value>
                    <ControlTemplate TargetType="RadioButton">
                        <Border x:Name="navBd" Background="{TemplateBinding Background}" CornerRadius="8" Padding="12,10">
                            <Grid>
                                <Grid.ColumnDefinitions>
                                    <ColumnDefinition Width="4"/>
                                    <ColumnDefinition Width="*"/>
                                </Grid.ColumnDefinitions>
                                <Border x:Name="navBar" Grid.Column="0" Width="3" Height="16" CornerRadius="2" Background="Transparent" VerticalAlignment="Center" Margin="0,0,8,0"/>
                                <ContentPresenter Grid.Column="1" VerticalAlignment="Center" Margin="6,0,0,0"/>
                            </Grid>
                        </Border>
                        <ControlTemplate.Triggers>
                            <Trigger Property="IsMouseOver" Value="True">
                                <Setter TargetName="navBd" Property="Background" Value="#1E293B"/>
                                <Setter TargetName="navBd" Property="TextElement.Foreground" Value="#E2E8F0"/>
                            </Trigger>
                            <Trigger Property="IsChecked" Value="True">
                                <Setter TargetName="navBd" Property="Background" Value="#1E3A8A"/>
                                <Setter TargetName="navBar" Property="Background" Value="#60A5FA"/>
                                <Setter TargetName="navBd" Property="TextElement.Foreground" Value="White"/>
                                <Setter Property="FontWeight" Value="SemiBold"/>
                            </Trigger>
                        </ControlTemplate.Triggers>
                    </ControlTemplate>
                </Setter.Value>
            </Setter>
        </Style>
    </Window.Resources>

    <Grid>
        <Grid.ColumnDefinitions>
            <ColumnDefinition Width="192"/>
            <ColumnDefinition Width="*"/>
        </Grid.ColumnDefinitions>

        <!-- 左侧独立导航栏 -->
        <Border Grid.Column="0" Background="#0F172A">
            <DockPanel LastChildFill="True">
                <StackPanel DockPanel.Dock="Top" Margin="18,20,14,16">
                    <StackPanel Orientation="Horizontal" VerticalAlignment="Center">
                        <Border Width="28" Height="28" CornerRadius="7" Background="#2563EB" Margin="0,0,10,0">
                            <TextBlock Text="P" Foreground="White" FontWeight="Bold" FontSize="15" HorizontalAlignment="Center" VerticalAlignment="Center"/>
                        </Border>
                        <StackPanel VerticalAlignment="Center">
                            <TextBlock Text="项目规范助手" Foreground="White" FontWeight="Bold" FontSize="15"/>
                            <TextBlock Text="AE · C4D · Blender · PR" Foreground="#64748B" FontSize="11" Margin="0,1,0,0"/>
                        </StackPanel>
                    </StackPanel>
                </StackPanel>

                <Border DockPanel.Dock="Top" Height="1" Background="#1E293B" Margin="14,0,14,12"/>

                <!-- 底部当前生效规范微卡片 -->
                <Border DockPanel.Dock="Bottom" Background="#1E293B" CornerRadius="8" Padding="12,10" Margin="12,10,12,14">
                    <StackPanel>
                        <TextBlock Text="当前生效规范" Foreground="#64748B" FontSize="11"/>
                        <TextBlock x:Name="TxtSidebarScheme" Text="标准后期项目规范" Foreground="#E2E8F0" FontWeight="SemiBold" FontSize="12" TextWrapping="Wrap" Margin="0,3,0,0"/>
                    </StackPanel>
                </Border>

                <StackPanel Margin="0,2,0,0">
                    <RadioButton x:Name="NavTab0" GroupName="MainNav" Style="{StaticResource NavItemStyle}" IsChecked="True" Content="1  新建 / 关联项目"/>
                    <RadioButton x:Name="NavTab1" GroupName="MainNav" Style="{StaticResource NavItemStyle}" Content="2  工程总览与备忘"/>
                    <RadioButton x:Name="NavTab2" GroupName="MainNav" Style="{StaticResource NavItemStyle}" Content="3  文件改名与归档"/>
                    <RadioButton x:Name="NavTab3" GroupName="MainNav" Style="{StaticResource NavItemStyle}" Content="4  插件与全局设置"/>
                    <RadioButton x:Name="NavTab4" GroupName="MainNav" Style="{StaticResource NavItemStyle}" Content="5  规范中心 / AI 定制"/>
                </StackPanel>
            </DockPanel>
        </Border>

        <!-- 右侧工作区 -->
        <Grid Grid.Column="1" Margin="16,12,16,10">
            <Grid.RowDefinitions>
                <RowDefinition Height="Auto"/>
                <RowDefinition Height="Auto"/>
                <RowDefinition Height="*"/>
                <RowDefinition Height="Auto"/>
            </Grid.RowDefinitions>

            <!-- 顶部激活项目信息卡片 -->
            <Border Grid.Row="0" Background="White" CornerRadius="10" Padding="14,9" Margin="0,0,0,8" BorderBrush="#E2E8F0" BorderThickness="1">
                <Grid>
                    <Grid.ColumnDefinitions>
                        <ColumnDefinition Width="*"/>
                        <ColumnDefinition Width="Auto"/>
                        <ColumnDefinition Width="Auto"/>
                    </Grid.ColumnDefinitions>
                    <StackPanel Orientation="Vertical" VerticalAlignment="Center">
                        <TextBlock Text="当前激活项目（AE / C4D / Blender 新建未命名工程时默认使用此项目）" FontSize="11" Foreground="#64748B"/>
                        <TextBlock x:Name="TxtActiveProject" Text="未选择项目" FontWeight="Bold" FontSize="13" Foreground="#0F172A" TextTrimming="CharacterEllipsis" Margin="0,2,0,0"/>
                    </StackPanel>
                    <StackPanel x:Name="PnlTopAuthor" Grid.Column="1" Orientation="Horizontal" VerticalAlignment="Center" Margin="12,0">
                        <TextBlock Text="默认署名：" VerticalAlignment="Center" Foreground="#475569" FontSize="12"/>
                        <TextBox x:Name="TxtTopAuthor" Width="88" Margin="4,0,6,0"/>
                        <Button x:Name="BtnSaveTopAuthor" Content="保存署名" Style="{StaticResource SecondaryBtn}" Padding="10,5"/>
                    </StackPanel>
                    <StackPanel Grid.Column="2" Orientation="Horizontal" VerticalAlignment="Center">
                        <Button x:Name="BtnOpenActiveDir" Content="打开文件夹" Style="{StaticResource SecondaryBtn}" Padding="10,5" Margin="0,0,6,0"/>
                        <Button x:Name="BtnDeactivateTop" Content="取消激活" Style="{StaticResource SecondaryBtn}" Padding="10,5"/>
                    </StackPanel>
                </Grid>
            </Border>

            <!-- 新手 3 步快速上手引导条（点击直接跳页，实时提醒路径/插件是否需要设置） -->
            <Border Grid.Row="1" x:Name="BorderGuideBar" Background="#EFF6FF" BorderBrush="#BFDBFE" BorderThickness="1" CornerRadius="8" Padding="10,6" Margin="0,0,0,10">
                <Grid>
                    <Grid.ColumnDefinitions>
                        <ColumnDefinition Width="Auto"/>
                        <ColumnDefinition Width="Auto"/>
                        <ColumnDefinition Width="Auto"/>
                        <ColumnDefinition Width="Auto"/>
                        <ColumnDefinition Width="*"/>
                    </Grid.ColumnDefinitions>
                    <TextBlock Grid.Column="0" Text="上手步骤：" FontWeight="SemiBold" Foreground="#1E3A8A" FontSize="12" VerticalAlignment="Center" Margin="2,0,8,0"/>
                    <Button Grid.Column="1" x:Name="BtnGuideStep1" Content="① 选规范 / AI 定制" Style="{StaticResource SecondaryBtn}" Padding="9,4" FontSize="11.5" Margin="0,0,8,0" ToolTip="点击跳转到【5 规范中心】，先挑好要用的目录和命名规范"/>
                    <Button Grid.Column="2" x:Name="BtnGuideStep2" Content="② 设路径与更新插件" Style="{StaticResource SecondaryBtn}" Padding="9,4" FontSize="11.5" Margin="0,0,8,0" ToolTip="点击跳转到【4 插件与全局设置】，指定项目存放根目录并安装/更新插件"/>
                    <Button Grid.Column="3" x:Name="BtnGuideStep3" Content="③ 新建项目开干" Style="{StaticResource SecondaryBtn}" Padding="9,4" FontSize="11.5" Margin="0,0,10,0" ToolTip="点击跳转到【1 新建/关联项目】，一键生成项目文件夹"/>
                    <TextBlock Grid.Column="4" x:Name="TxtGuideStatus" Text="正在检查环境..." Foreground="#1E40AF" FontSize="11.5" VerticalAlignment="Center" TextTrimming="CharacterEllipsis"/>
                </Grid>
            </Border>

            <!-- 主页面内容容器：隐藏默认 TabStrip，完全由左侧导航驱动 -->
            <TabControl x:Name="MainTabs" Grid.Row="2" Background="Transparent" BorderThickness="0" Padding="0">
                <TabControl.Template>
                    <ControlTemplate TargetType="TabControl">
                        <ContentPresenter x:Name="PART_SelectedContentHost" ContentSource="SelectedContent"/>
                    </ControlTemplate>
                </TabControl.Template>

                <!-- Tab 1: New / Link Project -->
                <TabItem Header="新建项目">
                    <ScrollViewer VerticalScrollBarVisibility="Auto" Padding="0,0,4,0">
                        <StackPanel>
                            <Border Background="White" BorderBrush="#E2E8F0" BorderThickness="1" CornerRadius="10" Padding="14,12" Margin="0,0,0,10">
                                <StackPanel>
                                    <Grid>
                                        <Grid.ColumnDefinitions>
                                            <ColumnDefinition Width="*"/>
                                            <ColumnDefinition Width="Auto"/>
                                        </Grid.ColumnDefinitions>
                                        <StackPanel Grid.Column="0">
                                            <TextBlock Text="新建标准项目" FontSize="14" FontWeight="SemiBold" Foreground="#0F172A"/>
                                            <TextBlock Text="填好基本信息后一键创建整套目录树、README 说明与项目门牌标签" FontSize="11.5" Foreground="#64748B" Margin="0,2,0,0"/>
                                        </StackPanel>
                                        <StackPanel Grid.Column="1" Orientation="Horizontal" VerticalAlignment="Center">
                                            <CheckBox x:Name="ChkEnableProjId" Content="启用项目编号" VerticalAlignment="Center" Margin="0,0,14,0" Foreground="#334155" FontSize="12" ToolTip="关闭后新建项目不再强制生成 P001 编号"/>
                                            <CheckBox x:Name="ChkEnableAuthor" Content="文件带制作人署名" VerticalAlignment="Center" Foreground="#334155" FontSize="12" ToolTip="个人单兵创作可关闭此项，工程和成片名不再带署名后缀"/>
                                        </StackPanel>
                                    </Grid>
                                    <Border Height="1" Background="#F1F5F9" Margin="0,8,0,10"/>

                                    <Grid>
                                        <Grid.RowDefinitions>
                                            <RowDefinition Height="Auto"/>
                                            <RowDefinition Height="Auto"/>
                                            <RowDefinition Height="Auto"/>
                                            <RowDefinition Height="Auto"/>
                                            <RowDefinition Height="Auto"/>
                                            <RowDefinition Height="Auto"/>
                                            <RowDefinition Height="Auto"/>
                                        </Grid.RowDefinitions>
                                        <Grid.ColumnDefinitions>
                                            <ColumnDefinition Width="116"/>
                                            <ColumnDefinition Width="*"/>
                                            <ColumnDefinition Width="118"/>
                                            <ColumnDefinition Width="*"/>
                                        </Grid.ColumnDefinitions>

                                        <TextBlock Grid.Row="0" Grid.Column="0" x:Name="LblProjCategory" Text="所属分组：" VerticalAlignment="Center" Margin="0,4" Visibility="Collapsed"/>
                                        <ComboBox Grid.Row="0" Grid.Column="1" Grid.ColumnSpan="3" x:Name="CmbProjCategory" Margin="0,4" Visibility="Collapsed" ToolTip="由当前规范 rules.json 的 project.categories 自动提供，选择不同分组会自动切换表单字段"/>

                                        <TextBlock Grid.Row="1" Grid.Column="0" x:Name="LblStartDate" Text="启动日期：" VerticalAlignment="Center" Margin="0,4"/>
                                        <TextBox Grid.Row="1" Grid.Column="1" x:Name="TxtStartDate" Margin="0,4,14,4"/>

                                        <TextBlock Grid.Row="1" Grid.Column="2" x:Name="LblProjId" Text="项目编号：" VerticalAlignment="Center" Margin="0,4"/>
                                        <StackPanel Grid.Row="1" Grid.Column="3" x:Name="PnlProjId" Orientation="Horizontal" Margin="0,4">
                                            <TextBox x:Name="TxtProjId" Width="100"/>
                                            <Button x:Name="BtnRefreshId" Content="自动检测" Style="{StaticResource SecondaryBtn}" Padding="10,5" Margin="6,0,0,0"/>
                                        </StackPanel>

                                        <TextBlock Grid.Row="2" Grid.Column="0" x:Name="LblProjectTitle" Text="项目 / 作品名称：" VerticalAlignment="Center" Margin="0,4"/>
                                        <TextBox Grid.Row="2" Grid.Column="1" x:Name="TxtProjectTitle" Margin="0,4,14,4" ToolTip="填具体作品或选题名，如：银河E8、MacBook M4开箱、个人练习测试"/>

                                        <TextBlock Grid.Row="2" Grid.Column="2" x:Name="LblClientName" Text="客户名称：" VerticalAlignment="Center" Margin="0,4"/>
                                        <TextBox Grid.Row="2" Grid.Column="3" x:Name="TxtClientName" Margin="0,4" ToolTip="商业项目填甲方/客户名；自媒体可填平台/栏目或留空"/>

                                        <TextBlock Grid.Row="3" Grid.Column="0" x:Name="LblProjectType" Text="作品类型(标签)：" VerticalAlignment="Center" Margin="0,4"/>
                                        <Grid Grid.Row="3" Grid.Column="1" Margin="0,4,14,4">
                                            <Grid.ColumnDefinitions>
                                                <ColumnDefinition Width="*"/>
                                                <ColumnDefinition Width="Auto"/>
                                            </Grid.ColumnDefinitions>
                                            <ComboBox Grid.Column="0" x:Name="CmbProjectType" IsEditable="True" ToolTip="可下拉选择或自定义常用作品类型，如：企业宣传片、口播测评、VLOG"/>
                                            <Button Grid.Column="1" x:Name="BtnManageTypes" Content="自定义" Style="{StaticResource SecondaryBtn}" Padding="8,4" Margin="6,0,0,0" ToolTip="添加、删除或重置自己的常用作品类型"/>
                                        </Grid>

                                        <TextBlock Grid.Row="3" Grid.Column="2" x:Name="LblCreateAuthor" Text="制作人署名：" VerticalAlignment="Center" Margin="0,4"/>
                                        <TextBox Grid.Row="3" Grid.Column="3" x:Name="TxtCreateAuthor" Margin="0,4"/>

                                        <TextBlock Grid.Row="4" Grid.Column="0" Text="文件前缀(短名)：" VerticalAlignment="Center" Margin="0,4"/>
                                        <TextBox Grid.Row="4" Grid.Column="1" x:Name="TxtFilePrefix" Margin="0,4,14,4" ToolTip="每个工程和成片文件名最前面的短名称（自动拼接，不满意可微调）"/>

                                        <CheckBox Grid.Row="4" Grid.Column="2" Grid.ColumnSpan="2" x:Name="ChkIncludeTypeInFolder" Content="把作品类型拼入目录名（如 作品名_宣传片）" VerticalAlignment="Center" Margin="0,4" Foreground="#475569" FontSize="12" ToolTip="不勾选时文件夹仅使用具体的「作品名称」；勾选后会在后面附上类型标签"/>

                                        <TextBlock Grid.Row="5" Grid.Column="0" Text="生成预览：" VerticalAlignment="Center" Foreground="#64748B" Margin="0,5"/>
                                        <Border Grid.Row="5" Grid.Column="1" Grid.ColumnSpan="3" Background="#F8FAFC" BorderBrush="#E2E8F0" BorderThickness="1" CornerRadius="6" Padding="10,6" Margin="0,5">
                                            <TextBlock x:Name="TxtPreviewProjPath" Foreground="#1D4ED8" FontWeight="Medium" VerticalAlignment="Center" TextWrapping="Wrap"/>
                                        </Border>

                                        <StackPanel Grid.Row="6" Grid.Column="1" Grid.ColumnSpan="3" Orientation="Horizontal" Margin="0,8,0,0">
                                            <Button x:Name="BtnCreateProject" Content="一键创建项目文件夹 + 门牌" Style="{StaticResource GreenBtn}"/>
                                            <TextBlock x:Name="TxtCreateHint" Text="将按当前规范自动生成整套子目录与项目说明" VerticalAlignment="Center" Foreground="#64748B" FontSize="11.5" Margin="12,0,0,0"/>
                                        </StackPanel>
                                    </Grid>
                                </StackPanel>
                            </Border>

                            <Border Background="White" BorderBrush="#E2E8F0" BorderThickness="1" CornerRadius="10" Padding="14,12">
                                <Grid>
                                    <Grid.RowDefinitions>
                                        <RowDefinition Height="Auto"/>
                                        <RowDefinition Height="Auto"/>
                                        <RowDefinition Height="165"/>
                                    </Grid.RowDefinitions>
                                    <Grid Grid.Row="0" Margin="0,0,0,10">
                                        <Grid.ColumnDefinitions>
                                            <ColumnDefinition Width="*"/>
                                            <ColumnDefinition Width="Auto"/>
                                        </Grid.ColumnDefinitions>
                                        <StackPanel Grid.Column="0">
                                            <TextBlock Text="已有项目列表" FontSize="14" FontWeight="SemiBold" Foreground="#0F172A"/>
                                            <TextBlock Text="双击任意项目即可设为当前激活项目" FontSize="11.5" Foreground="#64748B" Margin="0,2,0,0"/>
                                        </StackPanel>
                                        <StackPanel Grid.Column="1" Orientation="Horizontal" VerticalAlignment="Center">
                                            <Button x:Name="BtnLinkExisting" Content="关联老项目" Style="{StaticResource SecondaryBtn}" Margin="0,0,6,0" ToolTip="仅放小标签，绝不改动原有目录与文件"/>
                                            <Button x:Name="BtnSetSelectedActive" Content="设为当前激活" Style="{StaticResource SecondaryBtn}" Margin="0,0,6,0"/>
                                            <Button x:Name="BtnClearActive" Content="取消激活" Style="{StaticResource SecondaryBtn}" Margin="0,0,6,0"/>
                                            <Button x:Name="BtnRefreshProjects" Content="刷新" Style="{StaticResource SecondaryBtn}"/>
                                        </StackPanel>
                                    </Grid>
                                    <Border Grid.Row="1" Height="1" Background="#F1F5F9" Margin="0,0,0,10"/>
                                    <ListView Grid.Row="2" x:Name="LstProjects" BorderBrush="#E2E8F0" BorderThickness="1" Background="White">
                                        <ListView.View>
                                            <GridView>
                                                <GridViewColumn Header="激活状态" Width="90" DisplayMemberBinding="{Binding ActiveLabel}"/>
                                                <GridViewColumn Header="项目文件夹名称" Width="260" DisplayMemberBinding="{Binding Name}"/>
                                                <GridViewColumn Header="文件前缀" Width="110" DisplayMemberBinding="{Binding FilePrefix}"/>
                                                <GridViewColumn Header="门牌状态" Width="82" DisplayMemberBinding="{Binding MetaStatus}"/>
                                                <GridViewColumn Header="完整路径" Width="220" DisplayMemberBinding="{Binding Path}"/>
                                            </GridView>
                                        </ListView.View>
                                    </ListView>
                                </Grid>
                            </Border>
                        </StackPanel>
                    </ScrollViewer>
                </TabItem>

                <!-- Tab 2: Engineering Overview & Bookmarks -->
                <TabItem Header="工程总览">
                    <Border Background="White" BorderBrush="#E2E8F0" BorderThickness="1" CornerRadius="10" Padding="16">
                        <Grid>
                            <Grid.RowDefinitions>
                                <RowDefinition Height="Auto"/>
                                <RowDefinition Height="Auto"/>
                                <RowDefinition Height="2*" MinHeight="150"/>
                                <RowDefinition Height="8"/>
                                <RowDefinition Height="1*" MinHeight="130"/>
                            </Grid.RowDefinitions>

                            <Border Grid.Row="0" Background="#EFF6FF" CornerRadius="6" Padding="10,7" Margin="0,0,0,10">
                                <TextBlock Text="不改原工程文件名、不移动文件夹位置，仅在工具内部标注工程等级（★主工程 / ☆重点 / 测试）和详细多行备注，AE / C4D / Blender 插件会自动同步读取。" Foreground="#1E40AF" FontSize="12" TextWrapping="Wrap"/>
                            </Border>

                            <Grid Grid.Row="1" Margin="0,0,0,10">
                                <Grid.ColumnDefinitions>
                                    <ColumnDefinition Width="72"/>
                                    <ColumnDefinition Width="*"/>
                                    <ColumnDefinition Width="Auto"/>
                                    <ColumnDefinition Width="130"/>
                                    <ColumnDefinition Width="Auto"/>
                                    <ColumnDefinition Width="Auto"/>
                                    <ColumnDefinition Width="Auto"/>
                                </Grid.ColumnDefinitions>
                                <TextBlock Grid.Column="0" Text="查看项目：" VerticalAlignment="Center" Foreground="#475569"/>
                                <ComboBox Grid.Column="1" x:Name="CmbOverviewProject" Margin="0,0,10,0"/>
                                <TextBlock Grid.Column="2" Text="搜索：" VerticalAlignment="Center" Margin="0,0,6,0" Foreground="#475569"/>
                                <TextBox Grid.Column="3" x:Name="TxtSearchOverview" Margin="0,0,10,0" ToolTip="按文件名或备注关键词实时筛选"/>
                                <ComboBox Grid.Column="4" x:Name="CmbKindFilter" Width="116" Margin="0,0,10,0"/>
                                <CheckBox Grid.Column="5" x:Name="ChkStarredOnly" Content="只看 ★/☆" VerticalAlignment="Center" Margin="0,0,10,0"/>
                                <Button Grid.Column="6" x:Name="BtnScanOverview" Content="刷新" Style="{StaticResource SecondaryBtn}"/>
                            </Grid>

                            <ListView Grid.Row="2" x:Name="LstEngFiles" BorderBrush="#E2E8F0" BorderThickness="1">
                                <ListView.View>
                                    <GridView>
                                        <GridViewColumn Header="标记" Width="82" DisplayMemberBinding="{Binding StarLabel}"/>
                                        <GridViewColumn Header="类型" Width="52" DisplayMemberBinding="{Binding Kind}"/>
                                        <GridViewColumn Header="工程文件名" Width="255" DisplayMemberBinding="{Binding FileName}"/>
                                        <GridViewColumn Header="工程备注" Width="235" DisplayMemberBinding="{Binding NotePreview}"/>
                                        <GridViewColumn Header="修改时间" Width="125" DisplayMemberBinding="{Binding Modified}"/>
                                    </GridView>
                                </ListView.View>
                            </ListView>

                            <GridSplitter Grid.Row="3" Height="6" HorizontalAlignment="Stretch" VerticalAlignment="Center" Background="#F1F5F9" ResizeDirection="Rows" ShowsPreview="True" Cursor="SizeNS" ToolTip="上下拖动可调整工程列表与备注框高度"/>

                            <Border Grid.Row="4" Background="#F8FAFC" BorderBrush="#E2E8F0" BorderThickness="1" CornerRadius="8" Padding="12" Margin="0,2,0,0">
                                <Grid>
                                    <Grid.RowDefinitions>
                                        <RowDefinition Height="Auto"/>
                                        <RowDefinition Height="*"/>
                                    </Grid.RowDefinitions>
                                    <StackPanel Grid.Row="0" Orientation="Horizontal" Margin="0,0,0,8">
                                        <Button x:Name="BtnStarMain" Content="标为 ★ 主工程" Style="{StaticResource GreenBtn}" Margin="0,0,6,0"/>
                                        <Button x:Name="BtnStarKey" Content="标为 ☆ 重点工程" Margin="0,0,6,0"/>
                                        <Button x:Name="BtnStarTest" Content="标为 测试工程" Style="{StaticResource SecondaryBtn}" Margin="0,0,6,0"/>
                                        <Button x:Name="BtnStarClear" Content="取消标记" Style="{StaticResource SecondaryBtn}" Margin="0,0,16,0"/>
                                        <Button x:Name="BtnOpenEngFile" Content="用软件打开选中工程" Style="{StaticResource SecondaryBtn}" Margin="0,0,6,0"/>
                                        <Button x:Name="BtnOpenMemoTxt" Content="查看工程备忘.txt" Style="{StaticResource SecondaryBtn}"/>
                                    </StackPanel>
                                    <Grid Grid.Row="1">
                                        <Grid.ColumnDefinitions>
                                            <ColumnDefinition Width="72"/>
                                            <ColumnDefinition Width="*"/>
                                            <ColumnDefinition Width="Auto"/>
                                        </Grid.ColumnDefinitions>
                                        <TextBlock Grid.Column="0" Text="工程备注：" VerticalAlignment="Top" Margin="0,6,0,0" Foreground="#475569"/>
                                        <TextBox Grid.Column="1" x:Name="TxtSelectedNote" Margin="0,0,8,0" AcceptsReturn="True" TextWrapping="Wrap" VerticalScrollBarVisibility="Auto" MinHeight="64" VerticalAlignment="Stretch" VerticalContentAlignment="Top" ToolTip="选中上方工程后，可填写多行备注（如 1. 2. 3. 分点说明）；拖动上方分隔条可调大输入区域"/>
                                        <Button Grid.Column="2" x:Name="BtnSaveFileNote" Content="保存备注" VerticalAlignment="Top"/>
                                    </Grid>
                                </Grid>
                            </Border>
                        </Grid>
                    </Border>
                </TabItem>

                <!-- Tab 3: File Rename & Archive -->
                <TabItem Header="改名归档">
                    <Border Background="White" BorderBrush="#E2E8F0" BorderThickness="1" CornerRadius="10" Padding="16">
                        <Grid>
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
                                    <ColumnDefinition Width="170"/>
                                </Grid.ColumnDefinitions>
                                <TextBlock Grid.Column="0" Text="目标项目：" VerticalAlignment="Center" Foreground="#475569"/>
                                <ComboBox Grid.Column="1" x:Name="CmbTargetProject" Margin="0,0,12,0"/>
                                <TextBlock Grid.Column="2" Text="文件前缀：" VerticalAlignment="Center" Foreground="#475569"/>
                                <TextBox Grid.Column="3" x:Name="TxtRenamePrefix"/>
                            </Grid>

                            <Grid Grid.Row="1" Margin="0,0,0,8">
                                <Grid.ColumnDefinitions>
                                    <ColumnDefinition Width="95"/>
                                    <ColumnDefinition Width="*"/>
                                    <ColumnDefinition Width="85"/>
                                    <ColumnDefinition Width="170"/>
                                </Grid.ColumnDefinitions>
                                <TextBlock Grid.Column="0" Text="文件用途：" VerticalAlignment="Center" Foreground="#475569"/>
                                <ComboBox Grid.Column="1" x:Name="CmbRuleType" Margin="0,0,12,0"/>
                                <TextBlock Grid.Column="2" Text="分辨率：" VerticalAlignment="Center" Foreground="#475569"/>
                                <ComboBox Grid.Column="3" x:Name="CmbRes" IsEditable="True">
                                    <ComboBoxItem Content="1080p"/>
                                    <ComboBoxItem Content="4K"/>
                                    <ComboBoxItem Content="1080x1920"/>
                                    <ComboBoxItem Content="2K"/>
                                </ComboBox>
                            </Grid>

                            <Grid Grid.Row="2" Margin="0,0,0,12">
                                <Grid.ColumnDefinitions>
                                    <ColumnDefinition Width="95"/>
                                    <ColumnDefinition Width="*"/>
                                    <ColumnDefinition Width="85"/>
                                    <ColumnDefinition Width="206"/>
                                </Grid.ColumnDefinitions>
                                <TextBlock Grid.Column="0" Text="内容/场景名：" VerticalAlignment="Center" Foreground="#475569"/>
                                <TextBox Grid.Column="1" x:Name="TxtContentName" Margin="0,0,12,0" Text="主合成"/>
                                <TextBlock Grid.Column="2" Text="版本号：" VerticalAlignment="Center" Foreground="#475569"/>
                                <StackPanel Grid.Column="3" Orientation="Horizontal">
                                    <TextBox x:Name="TxtVersion" Width="74" Text="V01"/>
                                    <Button x:Name="BtnVerV01" Content="V01" Style="{StaticResource SecondaryBtn}" Padding="8,4" Margin="6,0,0,0"/>
                                    <Button x:Name="BtnVerV02" Content="V02" Style="{StaticResource SecondaryBtn}" Padding="8,4" Margin="4,0,0,0"/>
                                    <Button x:Name="BtnVerVF" Content="VF" Style="{StaticResource SecondaryBtn}" Padding="8,4" Margin="4,0,0,0"/>
                                </StackPanel>
                            </Grid>

                            <!-- Drag & Drop Zone -->
                            <Border Grid.Row="3" x:Name="DropZone" AllowDrop="True" Background="#F8FAFC" BorderBrush="#CBD5E1" BorderThickness="1.5" CornerRadius="8" Padding="12">
                                <Grid>
                                    <Grid.RowDefinitions>
                                        <RowDefinition Height="Auto"/>
                                        <RowDefinition Height="Auto"/>
                                        <RowDefinition Height="*"/>
                                        <RowDefinition Height="Auto"/>
                                    </Grid.RowDefinitions>
                                    <Border Grid.Row="0" Background="#FEF3C7" CornerRadius="6" Padding="10,7" Margin="0,0,0,8">
                                        <TextBlock Text="用途：把 AI 图片/视频、Word 文档、或 PR / 剪映导出的成品视频按规范改名归位。&#x0a;⚠️ 注意：已被 AE / PR 工程链接引用的素材或贴图，请勿直接移动改名，以免工程丢链接！" Foreground="#92400E" FontSize="12" TextWrapping="Wrap"/>
                                    </Border>
                                    <StackPanel Grid.Row="1" Orientation="Horizontal" Margin="0,0,0,8">
                                        <CheckBox x:Name="ChkKeepOriginal" Content="保留原文件（仅复制改名过去，不删源文件，更安全）" IsChecked="True" VerticalAlignment="Center" FontWeight="SemiBold" Foreground="#0F172A"/>
                                    </StackPanel>
                                    <ListBox Grid.Row="2" x:Name="LstDroppedFiles" BorderBrush="#CBD5E1" BorderThickness="1" AllowDrop="True"/>
                                    <StackPanel Grid.Row="3" Orientation="Vertical" Margin="0,8,0,0">
                                        <TextBlock Text="生成路径与文件名预览：" FontSize="11.5" Foreground="#64748B"/>
                                        <TextBox x:Name="TxtRenamePreview" IsReadOnly="True" Foreground="#1E3A8A" FontWeight="SemiBold" Margin="0,4,0,0"/>
                                    </StackPanel>
                                </Grid>
                            </Border>

                            <StackPanel Grid.Row="4" Orientation="Horizontal" Margin="0,12,0,0">
                                <Button x:Name="BtnExecMove" Content="执行规范改名并归档" Style="{StaticResource GreenBtn}" Margin="0,0,8,0"/>
                                <Button x:Name="BtnCopyFileName" Content="仅复制规范文件名（给 PR / 剪映导出粘贴）" Margin="0,0,8,0"/>
                                <Button x:Name="BtnCopyDirPath" Content="复制目标目录" Style="{StaticResource SecondaryBtn}" Margin="0,0,8,0"/>
                                <Button x:Name="BtnOpenRuleDir" Content="打开目标文件夹" Style="{StaticResource SecondaryBtn}" Margin="0,0,8,0"/>
                                <Button x:Name="BtnClearDrop" Content="清空列表" Style="{StaticResource SecondaryBtn}"/>
                            </StackPanel>
                        </Grid>
                    </Border>
                </TabItem>

                <!-- Tab 4: Settings & Plugins -->
                <TabItem Header="插件与设置">
                    <ScrollViewer VerticalScrollBarVisibility="Auto" Padding="0,0,4,0">
                        <StackPanel>
                            <Border Background="White" BorderBrush="#E2E8F0" BorderThickness="1" CornerRadius="10" Padding="16" Margin="0,0,0,12">
                                <StackPanel>
                                    <TextBlock Text="全局路径与默认参数" FontSize="14" FontWeight="SemiBold" Foreground="#0F172A"/>
                                    <TextBlock Text="设置项目的总存放路径与默认制作人署名" FontSize="11.5" Foreground="#64748B" Margin="0,2,0,0"/>
                                    <Border Height="1" Background="#F1F5F9" Margin="0,10,0,12"/>

                                    <Grid>
                                        <Grid.RowDefinitions>
                                            <RowDefinition Height="Auto"/>
                                            <RowDefinition Height="Auto"/>
                                            <RowDefinition Height="Auto"/>
                                            <RowDefinition Height="Auto"/>
                                        </Grid.RowDefinitions>
                                        <Grid.ColumnDefinitions>
                                            <ColumnDefinition Width="120"/>
                                            <ColumnDefinition Width="*"/>
                                            <ColumnDefinition Width="Auto"/>
                                        </Grid.ColumnDefinitions>

                                        <TextBlock Grid.Row="0" Grid.Column="0" Text="项目总根目录：" VerticalAlignment="Center" Margin="0,5" Foreground="#475569"/>
                                        <TextBox Grid.Row="0" Grid.Column="1" x:Name="TxtCfgRoot" Margin="0,5,8,5"/>
                                        <Button Grid.Row="0" Grid.Column="2" x:Name="BtnBrowseRoot" Content="浏览..." Style="{StaticResource SecondaryBtn}" Margin="0,5"/>

                                        <TextBlock Grid.Row="1" Grid.Column="0" x:Name="LblCfgAuthor" Text="默认制作人署名：" VerticalAlignment="Center" Margin="0,5" Foreground="#475569"/>
                                        <TextBox Grid.Row="1" Grid.Column="1" x:Name="TxtCfgAuthor" Margin="0,5,8,5"/>

                                        <TextBlock Grid.Row="2" Grid.Column="0" Text="功能开关：" VerticalAlignment="Center" Margin="0,5" Foreground="#475569"/>
                                        <StackPanel Grid.Row="2" Grid.Column="1" Grid.ColumnSpan="2" Orientation="Horizontal" Margin="0,5">
                                            <CheckBox x:Name="ChkCfgEnableProjId" Content="新建项目启用编号" VerticalAlignment="Center" Margin="0,0,18,0" Foreground="#334155" FontSize="12"/>
                                            <CheckBox x:Name="ChkCfgEnableAuthor" Content="文件名带制作人署名" VerticalAlignment="Center" Foreground="#334155" FontSize="12"/>
                                        </StackPanel>

                                        <StackPanel Grid.Row="3" Grid.Column="1" Orientation="Horizontal" Margin="0,10,0,0">
                                            <Button x:Name="BtnSaveSettings" Content="保存全局设置" Style="{StaticResource GreenBtn}" Margin="0,0,8,0"/>
                                            <Button x:Name="BtnCreateShortcut" Content="在桌面创建快捷方式" Style="{StaticResource SecondaryBtn}"/>
                                        </StackPanel>
                                    </Grid>
                                </StackPanel>
                            </Border>

                            <Border Background="White" BorderBrush="#E2E8F0" BorderThickness="1" CornerRadius="10" Padding="16">
                                <StackPanel>
                                    <TextBlock Text="AE / C4D / Blender 自动化插件状态" FontSize="14" FontWeight="SemiBold" Foreground="#0F172A"/>
                                    <TextBlock Text="自动扫描电脑上的后期与三维软件，一键安装或同步更新面板插件" FontSize="11.5" Foreground="#64748B" Margin="0,2,0,0"/>
                                    <Border Height="1" Background="#F1F5F9" Margin="0,10,0,12"/>

                                    <StackPanel Orientation="Horizontal" Margin="0,0,0,10">
                                        <Button x:Name="BtnInstallPlugins" Content="一键安装 / 更新 AE / C4D / Blender 插件" Style="{StaticResource GreenBtn}" Margin="0,0,8,0"/>
                                        <Button x:Name="BtnRefreshPlugins" Content="刷新检测" Style="{StaticResource SecondaryBtn}" Margin="0,0,10,0"/>
                                        <Border x:Name="BorderPluginHint" Background="#FEF3C7" CornerRadius="6" Padding="10,5" VerticalAlignment="Center">
                                            <TextBlock x:Name="TxtPluginHint" Text="正在检测本机插件状态..." Foreground="#92400E" FontSize="12" FontWeight="SemiBold"/>
                                        </Border>
                                    </StackPanel>
                                    <Border Background="#F8FAFC" BorderBrush="#E2E8F0" BorderThickness="1" CornerRadius="6" Padding="12">
                                        <TextBlock x:Name="TxtPluginStatus" TextWrapping="Wrap" FontFamily="Consolas" FontSize="12" Foreground="#1E293B"/>
                                    </Border>
                                    <TextBlock Text="使用提示：&#x0a;• After Effects：顶部菜单【窗口(Window)】最下方打开【项目规范助手.jsx】，可停靠在工作区。&#x0a;• Cinema 4D (2023 ~ 2026)：顶部菜单【扩展(Extensions)】打开【项目规范助手】面板，可直接停靠。&#x0a;• Blender (2.80 ~ 4.x+)：首次安装后在【编辑 → 偏好设置 → 插件(Add-ons)】搜索并勾选启用 ProjectSpecTool，即可在 3D 视图右侧边栏（N 键 → 项目规范）使用。" Foreground="#64748B" FontSize="12" TextWrapping="Wrap" Margin="0,10,0,0"/>
                                </StackPanel>
                            </Border>
                        </StackPanel>
                    </ScrollViewer>
                </TabItem>

                <!-- Tab 5: Rule Center & AI Customization -->
                <TabItem Header="规范中心">
                    <Grid>
                        <Grid.RowDefinitions>
                            <RowDefinition Height="Auto"/>
                            <RowDefinition Height="*"/>
                            <RowDefinition Height="Auto"/>
                        </Grid.RowDefinitions>

                        <!-- Row 0: 预设切换与操作卡（两行分明，不再挤作一团） -->
                        <Border Grid.Row="0" Background="White" BorderBrush="#E2E8F0" BorderThickness="1" CornerRadius="10" Padding="14,12" Margin="0,0,0,12">
                            <StackPanel>
                                <Grid>
                                    <Grid.ColumnDefinitions>
                                        <ColumnDefinition Width="Auto"/>
                                        <ColumnDefinition Width="300"/>
                                        <ColumnDefinition Width="Auto"/>
                                        <ColumnDefinition Width="Auto"/>
                                        <ColumnDefinition Width="*"/>
                                        <ColumnDefinition Width="Auto"/>
                                    </Grid.ColumnDefinitions>
                                    <TextBlock Grid.Column="0" Text="切换 / 预览内置预设：" VerticalAlignment="Center" FontWeight="SemiBold" Foreground="#0F172A" Margin="0,0,8,0"/>
                                    <ComboBox Grid.Column="1" x:Name="CmbRulePresets" Margin="0,0,8,0"/>
                                    <Button Grid.Column="2" x:Name="BtnApplyPreset" Content="应用此预设" Margin="0,0,6,0"/>
                                    <Button Grid.Column="3" x:Name="BtnUndoPreset" Content="撤销上次切换" Style="{StaticResource SecondaryBtn}" ToolTip="一键退回切换预设之前的方案"/>
                                    <Border Grid.Column="5" x:Name="BadgePresetState" Background="#DCFCE7" CornerRadius="12" Padding="10,4" VerticalAlignment="Center">
                                        <TextBlock x:Name="TxtPresetStateBadge" Text="● 当前已生效" Foreground="#166534" FontSize="11.5" FontWeight="SemiBold"/>
                                    </Border>
                                </Grid>

                                <Border Height="1" Background="#F1F5F9" Margin="0,10,0,10"/>

                                <Grid>
                                    <Grid.ColumnDefinitions>
                                        <ColumnDefinition Width="*"/>
                                        <ColumnDefinition Width="Auto"/>
                                    </Grid.ColumnDefinitions>
                                    <StackPanel Grid.Column="0" Orientation="Horizontal">
                                        <Button x:Name="BtnOpenManual" Content="打开规范手册" Style="{StaticResource SecondaryBtn}" Margin="0,0,8,0"/>
                                        <Button x:Name="BtnImportRules" Content="导入方案..." Style="{StaticResource SecondaryBtn}" Margin="0,0,8,0" ToolTip="从 json 文件导入别人分享的规范"/>
                                        <Button x:Name="BtnExportRules" Content="导出分享..." Style="{StaticResource SecondaryBtn}" Margin="0,0,8,0" ToolTip="把当前规范导出成 json 发给别人"/>
                                        <Button x:Name="BtnOpenRulesFile" Content="查看 rules.json" Style="{StaticResource SecondaryBtn}" Margin="0,0,8,0"/>
                                        <Button x:Name="BtnReloadRules" Content="重新加载规范" Style="{StaticResource SecondaryBtn}"/>
                                    </StackPanel>
                                    <Button Grid.Column="1" x:Name="BtnResetRules" Content="恢复出厂默认" Style="{StaticResource SecondaryBtn}" ToolTip="备份当前规范后恢复到出厂自带的标准后期规范"/>
                                </Grid>
                            </StackPanel>
                        </Border>

                        <!-- Row 1: 人话预览双栏（左：真实目录树预览；右：真实文件名效果） -->
                        <Grid Grid.Row="1">
                            <Grid.ColumnDefinitions>
                                <ColumnDefinition Width="360"/>
                                <ColumnDefinition Width="12"/>
                                <ColumnDefinition Width="*"/>
                            </Grid.ColumnDefinitions>

                            <Border Grid.Column="0" Background="White" BorderBrush="#E2E8F0" BorderThickness="1" CornerRadius="10" Padding="14">
                                <Grid>
                                    <Grid.RowDefinitions>
                                        <RowDefinition Height="Auto"/>
                                        <RowDefinition Height="Auto"/>
                                        <RowDefinition Height="*"/>
                                    </Grid.RowDefinitions>
                                    <TextBlock Grid.Row="0" x:Name="TxtSchemeHeader" Text="当前规范：标准后期项目规范（默认）" FontSize="13.5" FontWeight="SemiBold" Foreground="#0F172A" TextWrapping="Wrap" Margin="0,0,0,8"/>
                                    <Border Grid.Row="1" Background="#F8FAFC" BorderBrush="#E2E8F0" BorderThickness="1" CornerRadius="6" Padding="10,8" Margin="0,0,0,10">
                                        <TextBlock x:Name="TxtRuleSummary" TextWrapping="Wrap" FontSize="12" Foreground="#334155" LineHeight="19"/>
                                    </Border>
                                    <TextBox Grid.Row="2" x:Name="TxtRuleFoldersPreview" IsReadOnly="True" AcceptsReturn="True" TextWrapping="NoWrap" VerticalScrollBarVisibility="Auto" HorizontalScrollBarVisibility="Auto" VerticalContentAlignment="Top" FontFamily="Consolas, Microsoft YaHei UI" FontSize="12" Foreground="#1E293B" Padding="8"/>
                                </Grid>
                            </Border>

                            <Border Grid.Column="2" Background="White" BorderBrush="#E2E8F0" BorderThickness="1" CornerRadius="10" Padding="14">
                                <Grid>
                                    <Grid.RowDefinitions>
                                        <RowDefinition Height="Auto"/>
                                        <RowDefinition Height="*"/>
                                    </Grid.RowDefinitions>
                                    <TextBlock Grid.Row="0" Text="每种文件存到哪、叫什么名字（用途 / 落点目录 / 示例文件名）" FontSize="13.5" FontWeight="SemiBold" Foreground="#0F172A" Margin="0,0,0,10"/>
                                    <ListView Grid.Row="1" x:Name="LstRuleOverview" BorderBrush="#E2E8F0" BorderThickness="1" HorizontalContentAlignment="Stretch">
                                        <ListView.ItemTemplate>
                                            <DataTemplate>
                                                <Grid Margin="2,5">
                                                    <Grid.RowDefinitions>
                                                        <RowDefinition Height="Auto"/>
                                                        <RowDefinition Height="Auto"/>
                                                        <RowDefinition Height="Auto"/>
                                                    </Grid.RowDefinitions>
                                                    <Grid Grid.Row="0">
                                                        <Grid.ColumnDefinitions>
                                                            <ColumnDefinition Width="*"/>
                                                            <ColumnDefinition Width="Auto"/>
                                                        </Grid.ColumnDefinitions>
                                                        <TextBlock Text="{Binding Label}" FontSize="12.5" FontWeight="SemiBold" Foreground="#0F172A"/>
                                                        <TextBlock Grid.Column="1" Text="{Binding Apps}" FontSize="11" Foreground="#64748B" Margin="8,1,0,0"/>
                                                    </Grid>
                                                    <TextBlock Grid.Row="1" Text="{Binding Dir}" FontSize="11.5" Foreground="#475569" TextTrimming="CharacterEllipsis" Margin="0,2,0,0"/>
                                                    <TextBlock Grid.Row="2" Text="{Binding Preview}" FontSize="12" FontFamily="Consolas, Microsoft YaHei UI" Foreground="#1D4ED8" TextTrimming="CharacterEllipsis" Margin="0,1,0,0"/>
                                                </Grid>
                                            </DataTemplate>
                                        </ListView.ItemTemplate>
                                    </ListView>
                                </Grid>
                            </Border>
                        </Grid>

                        <!-- Row 2: AI 定制入口卡片（简洁收口在底部） -->
                        <Border Grid.Row="2" Background="#EFF6FF" BorderBrush="#BFDBFE" BorderThickness="1" CornerRadius="10" Padding="14,10" Margin="0,12,0,0">
                            <Grid>
                                <Grid.ColumnDefinitions>
                                    <ColumnDefinition Width="*"/>
                                    <ColumnDefinition Width="Auto"/>
                                </Grid.ColumnDefinitions>
                                <StackPanel Grid.Column="0" VerticalAlignment="Center" Margin="0,0,16,0">
                                    <TextBlock Text="想按自己或公司习惯完全定制这套软件？让本机 AI 规范架构师陪你一起梳理" FontWeight="SemiBold" Foreground="#1E3A8A" FontSize="13"/>
                                    <TextBlock Text="复制指令发给 WorkBuddy / Antigravity / Cursor：AI 会先陪你聊清目录边界和命名流派，你确认满意后才写入本软件。" Foreground="#1E40AF" FontSize="11.5" Margin="0,2,0,0"/>
                                </StackPanel>
                                <Button Grid.Column="1" x:Name="BtnCopyAiPrompt" Content="复制 AI 规范定制指令" Style="{StaticResource GreenBtn}" VerticalAlignment="Center"/>
                            </Grid>
                        </Border>
                    </Grid>
                </TabItem>
            </TabControl>

            <!-- 底部状态栏 -->
            <Border Grid.Row="3" Background="White" BorderBrush="#E2E8F0" BorderThickness="1" CornerRadius="8" Padding="12,7" Margin="0,10,0,0">
                <TextBlock x:Name="TxtStatus" Text="就绪。" Foreground="#475569" FontSize="12"/>
            </Border>
        </Grid>
    </Grid>
</Window>
"@

$reader = New-Object System.Xml.XmlNodeReader $xaml
$window = [Windows.Markup.XamlReader]::Load($reader)

$icoPath = Join-Path $PSScriptRoot "app.ico"
if (Test-Path -LiteralPath $icoPath) {
    try { $window.Icon = [System.Windows.Media.Imaging.BitmapFrame]::Create([Uri]::new($icoPath)) } catch {}
}

$ctrl = @{}
$xaml.SelectNodes("//*[@*[local-name()='Name']]") | ForEach-Object {
    $name = $_.Attributes["x:Name"].Value
    if (-not $name) { $name = $_.Attributes["Name"].Value }
    if ($name) { $ctrl[$name] = $window.FindName($name) }
}

# 绑定左侧导航与隐藏的 MainTabs
$navButtons = @($ctrl["NavTab0"], $ctrl["NavTab1"], $ctrl["NavTab2"], $ctrl["NavTab3"], $ctrl["NavTab4"])
function Select-MainTab {
    param([int]$Index)
    if ($Index -ge 0 -and $Index -lt $ctrl["MainTabs"].Items.Count) {
        $ctrl["MainTabs"].SelectedIndex = $Index
        if ($navButtons[$Index]) { $navButtons[$Index].IsChecked = $true }
    }
}
for ($i = 0; $i -lt $navButtons.Count; $i++) {
    $idxCapture = $i
    if ($navButtons[$i]) {
        $navButtons[$i].Add_Checked({
            $ctrl["MainTabs"].SelectedIndex = $idxCapture
        }.GetNewClosure())
    }
}
# 反向同步：页签被别人切走（键盘、引导条、代码）时，左侧高亮也要跟过去
$ctrl["MainTabs"].Add_SelectionChanged({
    $idx = $ctrl["MainTabs"].SelectedIndex
    if ($idx -ge 0 -and $idx -lt $navButtons.Count -and $navButtons[$idx] -and -not $navButtons[$idx].IsChecked) {
        $navButtons[$idx].IsChecked = $true
    }
})
if ($ctrl["BtnGuideStep1"]) { $ctrl["BtnGuideStep1"].Add_Click({ Select-MainTab -Index 4 }) }
if ($ctrl["BtnGuideStep2"]) { $ctrl["BtnGuideStep2"].Add_Click({ Select-MainTab -Index 3 }) }
if ($ctrl["BtnGuideStep3"]) { $ctrl["BtnGuideStep3"].Add_Click({ Select-MainTab -Index 0 }) }

$Script:BuiltinPresets = @(Get-BuiltinRulePresets)
$Script:ActivePresetIndex = -1
$Script:SuppressPresetComboEvent = $false

function Get-EffectiveEnableProjectId {
    param($Config = $null, $Rules = $null)
    if (-not $Config) { $Config = Get-GlobalConfig }
    if ($null -ne $Config.PSObject.Properties["enableProjectId"] -and $null -ne $Config.enableProjectId) {
        return [bool]$Config.enableProjectId
    }
    if (-not $Rules) { $Rules = Get-SpecRules }
    $fTpl = if ($Rules.project -and $Rules.project.folderTemplate) { [string]$Rules.project.folderTemplate } else { "{ID}_{DATE}_{CLIENT}_{PROJECT}" }
    return (($fTpl -match '\{ID\}') -or ($fTpl -match '\{_ID\}'))
}

function Get-EffectiveEnableAuthor {
    param($Config = $null)
    if (-not $Config) { $Config = Get-GlobalConfig }
    if ($null -ne $Config.PSObject.Properties["enableAuthor"] -and $null -ne $Config.enableAuthor) {
        return [bool]$Config.enableAuthor
    }
    return $true
}

function Get-CategoryMode {
    param([string]$CategoryName = "", $Rules = $null)
    $c = if ($CategoryName) { $CategoryName.Trim() } else { "" }
    if ($c) {
        if (($c -match '个人|练习|实验|创作') -and ($c -notmatch '商业|商单|客户')) { return "personal" }
        if (($c -match '自媒体|日常|账号|B站|抖音|小红书') -and ($c -notmatch '商单|商业|客户')) { return "media_daily" }
        return "commercial"
    }
    if (-not $Rules) { $Rules = Get-SpecRules }
    $tpl = if ($Rules.project -and $Rules.project.folderTemplate) { [string]$Rules.project.folderTemplate } else { "" }
    if ($tpl -and ($tpl -notmatch '\{_?CLIENT\}')) { return "personal" }
    return "commercial"
}

function Get-ComposedProjectSegment {
    param([string]$Title, [string]$TypeTag, [bool]$IncludeType = $false)
    $t = if ($Title) { $Title.Trim() } else { "" }
    $k = if ($TypeTag) { $TypeTag.Trim() } else { "" }
    if ($t) {
        if ($IncludeType -and $k -and ($t -ne $k)) { return "${t}_${k}" }
        return $t
    }
    if ($IncludeType -and $k) { return $k }
    return ""
}

function Get-SelectedProjectCategory {
    if ($ctrl["CmbProjCategory"] -and $ctrl["CmbProjCategory"].Visibility -eq [System.Windows.Visibility]::Visible -and $ctrl["CmbProjCategory"].SelectedItem) {
        return ([string]$ctrl["CmbProjCategory"].SelectedItem).Trim()
    }
    return ""
}

# 按当前分组重填「作品类型」下拉。切分组时必须重填，否则会拿上一组的类型去建目录。
function Update-ProjectTypeCombo {
    param([switch]$KeepText, $Rules = $null)
    if (-not $ctrl["CmbProjectType"]) { return }
    if (-not $Rules) { $Rules = Get-SpecRules }
    $cat = Get-SelectedProjectCategory
    $types = @(Get-EffectiveProjectTypes -Rules $Rules -Category $cat)
    $prev = if ($KeepText) { $ctrl["CmbProjectType"].Text } else { "" }
    $ctrl["CmbProjectType"].Items.Clear()
    foreach ($pt in $types) {
        $cb = New-Object System.Windows.Controls.ComboBoxItem
        $cb.Content = [string]$pt
        $ctrl["CmbProjectType"].Items.Add($cb) | Out-Null
    }
    if ($prev) {
        $ctrl["CmbProjectType"].Text = $prev
    } elseif ($ctrl["CmbProjectType"].Items.Count -gt 0) {
        # 空着看起来像坏了；默认选第一个，反正"拼入目录名"默认不勾，不影响目录名
        $ctrl["CmbProjectType"].SelectedIndex = 0
    }
    $ctrl["CmbProjectType"].ToolTip = if ($cat) {
        "「$cat」分组的常用类型，可下拉选择或直接输入；点「自定义」只改这一组"
    } else {
        "可下拉选择或自定义常用作品类型，如：企业宣传片、口播测评、VLOG"
    }
}

function Update-CreateFormLayout {
    $cfg = Get-GlobalConfig
    $rules = Get-SpecRules
    $catDir = if ($ctrl["CmbProjCategory"] -and $ctrl["CmbProjCategory"].Visibility -eq [System.Windows.Visibility]::Visible -and $ctrl["CmbProjCategory"].SelectedItem) { [string]$ctrl["CmbProjCategory"].SelectedItem } else { "" }
    $catMode = Get-CategoryMode -CategoryName $catDir -Rules $rules
    $idEnabled = Get-EffectiveEnableProjectId -Config $cfg -Rules $rules
    $authorEnabled = Get-EffectiveEnableAuthor -Config $cfg

    if ($ctrl["LblProjId"] -and $ctrl["PnlProjId"]) {
        $idVis = if ($idEnabled) { [System.Windows.Visibility]::Visible } else { [System.Windows.Visibility]::Collapsed }
        $ctrl["LblProjId"].Visibility = $idVis
        $ctrl["PnlProjId"].Visibility = $idVis
    }

    $authVis = if ($authorEnabled) { [System.Windows.Visibility]::Visible } else { [System.Windows.Visibility]::Collapsed }
    if ($ctrl["PnlTopAuthor"]) { $ctrl["PnlTopAuthor"].Visibility = $authVis }
    if ($ctrl["LblCreateAuthor"] -and $ctrl["TxtCreateAuthor"]) {
        $ctrl["LblCreateAuthor"].Visibility = $authVis
        $ctrl["TxtCreateAuthor"].Visibility = $authVis
    }
    if ($ctrl["LblCfgAuthor"] -and $ctrl["TxtCfgAuthor"]) {
        $ctrl["LblCfgAuthor"].Visibility = $authVis
        $ctrl["TxtCfgAuthor"].Visibility = $authVis
    }

    if ($ctrl["LblClientName"] -and $ctrl["TxtClientName"] -and $ctrl["LblProjectTitle"]) {
        switch ($catMode) {
            "personal" {
                $ctrl["LblProjectTitle"].Text = "作品 / 练习名称："
                $ctrl["TxtProjectTitle"].ToolTip = "填写这次个人作品或练习的名字，如：材质练习、概念短片"
                $ctrl["LblClientName"].Visibility = [System.Windows.Visibility]::Collapsed
                $ctrl["TxtClientName"].Visibility = [System.Windows.Visibility]::Collapsed
            }
            "media_daily" {
                $ctrl["LblProjectTitle"].Text = "选题 / 作品名称："
                $ctrl["TxtProjectTitle"].ToolTip = "填写这期视频/作品的具体名称，如：MacBook开箱、第12期教程"
                $ctrl["LblClientName"].Text = "平台 / 栏目(可选)："
                $ctrl["TxtClientName"].ToolTip = "可选，如 B站 / 小红书 / 抖音，在自己账号日常更新留空即可"
                $ctrl["LblClientName"].Visibility = [System.Windows.Visibility]::Visible
                $ctrl["TxtClientName"].Visibility = [System.Windows.Visibility]::Visible
            }
            default {
                $ctrl["LblProjectTitle"].Text = "项目 / 作品名称："
                $ctrl["TxtProjectTitle"].ToolTip = "填写具体项目或作品名字，如：银河E8主视觉、新品发布会"
                $fTplBind = if ($rules.project -and $rules.project.folderTemplate) { [string]$rules.project.folderTemplate } else { "{ID}_{DATE}_{CLIENT}_{PROJECT}" }
                $ctrl["LblClientName"].Text = if ($fTplBind -match '\{_CLIENT\}' -and -not $catDir) { "客户名称(可选)：" } else { "客户名称：" }
                $ctrl["TxtClientName"].ToolTip = "填写甲方或客户名称，如：Apple、吉利"
                $ctrl["LblClientName"].Visibility = [System.Windows.Visibility]::Visible
                $ctrl["TxtClientName"].Visibility = [System.Windows.Visibility]::Visible
            }
        }
    }
}

function Show-CustomTypesDialog {
    param($OwnerWindow, [string]$Category = "")
    $catName = if ($Category) { ([string]$Category).Trim() } else { "" }
    $scopeHint = if ($catName) {
        "正在编辑「$catName」分组的常用类型——只影响这一组，其它分组不受影响。"
    } else {
        "当前规范没有分组，这里的类型对所有项目生效。"
    }
    $dlgXaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="自定义作品类型预设" Width="420" Height="420"
        WindowStartupLocation="CenterOwner" ResizeMode="NoResize"
        Background="#F8FAFC" FontFamily="Microsoft YaHei UI">
    <Grid Margin="16">
        <Grid.RowDefinitions>
            <RowDefinition Height="Auto"/>
            <RowDefinition Height="Auto"/>
            <RowDefinition Height="*"/>
            <RowDefinition Height="Auto"/>
        </Grid.RowDefinitions>
        <TextBlock Grid.Row="0" x:Name="TxtScopeHint" Text="$scopeHint" FontSize="12.5" Foreground="#334155" Margin="0,0,0,10" TextWrapping="Wrap"/>
        <Grid Grid.Row="1" Margin="0,0,0,10">
            <Grid.ColumnDefinitions>
                <ColumnDefinition Width="*"/>
                <ColumnDefinition Width="Auto"/>
            </Grid.ColumnDefinitions>
            <TextBox x:Name="TxtNewType" Height="30" Padding="8,4" FontSize="12.5" VerticalContentAlignment="Center"/>
            <Button Grid.Column="1" x:Name="BtnAddType" Content="添加" Width="68" Height="30" Margin="8,0,0,0" Background="#2563EB" Foreground="White" BorderThickness="0"/>
        </Grid>
        <ListBox x:Name="LstTypes" Grid.Row="2" BorderBrush="#CBD5E1" BorderThickness="1" Padding="4" FontSize="12.5"/>
        <Grid Grid.Row="3" Margin="0,12,0,0">
            <Grid.ColumnDefinitions>
                <ColumnDefinition Width="Auto"/>
                <ColumnDefinition Width="Auto"/>
                <ColumnDefinition Width="*"/>
                <ColumnDefinition Width="Auto"/>
                <ColumnDefinition Width="Auto"/>
            </Grid.ColumnDefinitions>
            <Button Grid.Column="0" x:Name="BtnDelType" Content="删除选中" Height="30" Padding="10,0" Background="#FFFFFF" BorderBrush="#CBD5E1" Foreground="#334155"/>
            <Button Grid.Column="1" x:Name="BtnResetTypes" Content="恢复预设默认" Height="30" Padding="10,0" Margin="8,0,0,0" Background="#FFFFFF" BorderBrush="#CBD5E1" Foreground="#334155"/>
            <Button Grid.Column="3" x:Name="BtnCancelTypes" Content="取消" Width="68" Height="30" Margin="0,0,8,0" Background="#FFFFFF" BorderBrush="#CBD5E1" Foreground="#334155"/>
            <Button Grid.Column="4" x:Name="BtnSaveTypes" Content="保存应用" Width="82" Height="30" Background="#16A34A" Foreground="White" BorderThickness="0"/>
        </Grid>
    </Grid>
</Window>
"@
    $dXml = New-Object System.Xml.XmlNodeReader ([xml]$dlgXaml)
    $dlg = [Windows.Markup.XamlReader]::Load($dXml)
    if ($OwnerWindow) { $dlg.Owner = $OwnerWindow }
    $txtNew = $dlg.FindName("TxtNewType")
    $lst = $dlg.FindName("LstTypes")
    $currentTypes = @(Get-EffectiveProjectTypes -Category $catName)
    foreach ($pt in $currentTypes) { $lst.Items.Add([string]$pt) | Out-Null }

    $dlg.FindName("BtnAddType").Add_Click({
        $v = $txtNew.Text.Trim()
        if ($v -and -not ($lst.Items -contains $v)) {
            $lst.Items.Add($v) | Out-Null
            $txtNew.Text = ""
            $txtNew.Focus()
        }
    })
    $dlg.FindName("BtnDelType").Add_Click({
        if ($lst.SelectedIndex -ge 0) { $lst.Items.RemoveAt($lst.SelectedIndex) }
    })
    $dlg.FindName("BtnResetTypes").Add_Click({
        $lst.Items.Clear()
        $r = Get-SpecRules
        $defs = @()
        if ($catName -and $r.project -and $r.project.defaultProjectTypesByCategory) {
            $prop = $r.project.defaultProjectTypesByCategory.PSObject.Properties[$catName]
            if ($prop -and $prop.Value) { $defs = @($prop.Value) }
        }
        if ($defs.Count -eq 0) {
            $defs = if ($r.project -and $r.project.defaultProjectTypes) { @($r.project.defaultProjectTypes) } else { @("企业宣传片", "产品宣传片", "口播测评", "短片", "三维动画") }
        }
        foreach ($pt in $defs) { if ($pt) { $lst.Items.Add([string]$pt) | Out-Null } }
    })
    $dlg.FindName("BtnCancelTypes").Add_Click({ $dlg.DialogResult = $false; $dlg.Close() })
    $dlg.FindName("BtnSaveTypes").Add_Click({
        $items = @()
        foreach ($it in $lst.Items) {
            $s = ([string]$it).Trim()
            if ($s) { $items += $s }
        }
        $cfg = Get-GlobalConfig
        if (-not $catName) {
            # 没有分组：沿用旧字段，保持向后兼容
            $cfg.customProjectTypes = @($items)
        } else {
            # 与预设默认完全一致就视为"回到预设"：删掉覆盖项，以后换预设还能跟着变
            $r = Get-SpecRules
            $presetDefs = @()
            if ($r.project -and $r.project.defaultProjectTypesByCategory) {
                $pp = $r.project.defaultProjectTypesByCategory.PSObject.Properties[$catName]
                if ($pp -and $pp.Value) {
                    $presetDefs = @($pp.Value | ForEach-Object { ([string]$_).Trim() } | Where-Object { $_ })
                }
            }
            if ($presetDefs.Count -eq 0 -and $r.project -and $r.project.defaultProjectTypes) {
                $presetDefs = @($r.project.defaultProjectTypes | ForEach-Object { ([string]$_).Trim() } | Where-Object { $_ })
            }
            $same = ($items.Count -eq $presetDefs.Count) -and (@(Compare-Object -ReferenceObject @($presetDefs) -DifferenceObject @($items)).Count -eq 0)
            if ($same) {
                if ($cfg.PSObject.Properties["customProjectTypesByCategory"]) {
                    $cfg.customProjectTypesByCategory.PSObject.Properties.Remove($catName)
                }
            } else {
                $cfg = Set-CustomCategoryTypes -Category $catName -Items $items -Config $cfg
            }
        }
        Save-GlobalConfig -Config $cfg
        $dlg.DialogResult = $true
        $dlg.Close()
    })
    return $dlg.ShowDialog()
}

function Sync-RulePresetsDropdown {
    $activeRules = Get-SpecRules
    $activeScheme = if ($activeRules.schemeName) { [string]$activeRules.schemeName } else { "" }
    $Script:BuiltinPresets = @(Get-BuiltinRulePresets)
    $prevSuppress = $Script:SuppressPresetComboEvent
    $Script:SuppressPresetComboEvent = $true
    try {
        $ctrl["CmbRulePresets"].Items.Clear()
        $matchIdx = -1
        for ($i = 0; $i -lt $Script:BuiltinPresets.Count; $i++) {
            $pr = $Script:BuiltinPresets[$i]
            $pi = New-Object System.Windows.Controls.ComboBoxItem
            $pi.Content = [string]$pr.schemeName
            $pi.Tag = $pr
            $ctrl["CmbRulePresets"].Items.Add($pi) | Out-Null
            if ($activeScheme -and [string]$pr.schemeName -eq $activeScheme) {
                $matchIdx = $i
            }
        }
        if ($matchIdx -lt 0) {
            $customItem = New-Object System.Windows.Controls.ComboBoxItem
            $label = if ($activeScheme) { $activeScheme } else { "自定义方案" }
            $customItem.Content = "当前定制：$label"
            $customItem.Tag = "CURRENT_CUSTOM"
            $ctrl["CmbRulePresets"].Items.Add($customItem) | Out-Null
            $matchIdx = $ctrl["CmbRulePresets"].Items.Count - 1
        }
        $Script:ActivePresetIndex = $matchIdx
        $ctrl["CmbRulePresets"].SelectedIndex = $matchIdx
        if ($ctrl["BtnApplyPreset"]) { $ctrl["BtnApplyPreset"].IsEnabled = $false }
    } finally {
        $Script:SuppressPresetComboEvent = $prevSuppress
    }
}

Sync-RulePresetsDropdown

function Format-FoldersAsTreeText {
    param([string[]]$Folders, [string]$ExampleRoot = "")
    if (-not $Folders -or $Folders.Count -eq 0) { return "（暂无子目录）" }
    $root = New-Object System.Collections.Specialized.OrderedDictionary
    foreach ($rel in $Folders) {
        $parts = @(([string]$rel).Replace("/", "\").Trim("\").Split("\") | Where-Object { $_ })
        $cur = $root
        foreach ($p in $parts) {
            if (-not $cur.Contains($p)) {
                $cur.Add($p, (New-Object System.Collections.Specialized.OrderedDictionary))
            }
            $cur = $cur[$p]
        }
    }
    $lines = New-Object System.Collections.Generic.List[string]
    if ($ExampleRoot) { $lines.Add("$ExampleRoot\") }
    function Walk-TreeNode {
        param($Node, [string]$Prefix)
        $keys = @($Node.Keys)
        for ($i = 0; $i -lt $keys.Count; $i++) {
            $k = $keys[$i]
            $isLast = ($i -eq ($keys.Count - 1))
            $branch = if ($isLast) { "└─ " } else { "├─ " }
            $lines.Add("$Prefix$branch$k")
            $nextPrefix = $Prefix + $(if ($isLast) { "   " } else { "│  " })
            Walk-TreeNode -Node $Node[$k] -Prefix $nextPrefix
        }
    }
    Walk-TreeNode -Node $root -Prefix ""
    return ($lines -join "`r`n")
}

function Refresh-RulesBindings {
    $rules = Get-SpecRules
    $fmt = $rules.formats
    $v1 = Format-SpecVersion -Major 1 -Minor 0 -Mode "major" -Formats $fmt
    $v2 = Format-SpecVersion -Major 2 -Minor 0 -Mode "major" -Formats $fmt
    $vf = if ($fmt.finalTag) { [string]$fmt.finalTag } else { "VF" }
    $ctrl["BtnVerV01"].Content = $v1
    $ctrl["BtnVerV02"].Content = $v2
    $ctrl["BtnVerVF"].Content = $vf
    $ctrl["TxtVersion"].Text = $v1

    $prevRuleKey = if ($ctrl["CmbRuleType"].SelectedItem) { $ctrl["CmbRuleType"].SelectedItem.Tag } else { "" }
    $ctrl["CmbRuleType"].Items.Clear()
    $selIdx = 0
    $rIdx = 0
    foreach ($nr in @($rules.namingRules)) {
        if ($nr.showInDesktop -eq $false) { continue }
        $ci = New-Object System.Windows.Controls.ComboBoxItem
        $ci.Content = [string]$nr.label
        $ci.Tag = [string]$nr.key
        $ctrl["CmbRuleType"].Items.Add($ci) | Out-Null
        if ($prevRuleKey -and $nr.key -eq $prevRuleKey) { $selIdx = $rIdx }
        $rIdx++
    }
    if ($ctrl["CmbRuleType"].Items.Count -gt 0) { $ctrl["CmbRuleType"].SelectedIndex = $selIdx }

    $prevKind = if ($ctrl["CmbKindFilter"].SelectedItem) { $ctrl["CmbKindFilter"].SelectedItem.Tag } else { "ALL" }
    $ctrl["CmbKindFilter"].Items.Clear()
    $allItem = New-Object System.Windows.Controls.ComboBoxItem
    $allItem.Content = "全部类型"
    $allItem.Tag = "ALL"
    $ctrl["CmbKindFilter"].Items.Add($allItem) | Out-Null
    $kIdx = 0
    $i = 1
    foreach ($sa in (Get-ScanAppsSpec -Rules $rules)) {
        $ki = New-Object System.Windows.Controls.ComboBoxItem
        $ki.Content = [string]$sa.label
        $ki.Tag = [string]$sa.kind
        $ctrl["CmbKindFilter"].Items.Add($ki) | Out-Null
        if ($sa.kind -eq $prevKind) { $kIdx = $i }
        $i++
    }
    $ctrl["CmbKindFilter"].SelectedIndex = $kIdx

    if ($ctrl["CmbProjCategory"] -and $ctrl["LblProjCategory"]) {
        $cats = if ($rules.project -and $rules.project.categories) { @($rules.project.categories | Where-Object { $_ }) } else { @() }
        if ($cats.Count -gt 0) {
            $prevCat = if ($ctrl["CmbProjCategory"].SelectedItem) { [string]$ctrl["CmbProjCategory"].SelectedItem } else { "" }
            $ctrl["CmbProjCategory"].Items.Clear()
            $catSel = 0
            for ($ci = 0; $ci -lt $cats.Count; $ci++) {
                $ctrl["CmbProjCategory"].Items.Add([string]$cats[$ci]) | Out-Null
                if ($prevCat -and $cats[$ci] -eq $prevCat) { $catSel = $ci }
            }
            $ctrl["CmbProjCategory"].SelectedIndex = $catSel
            $ctrl["LblProjCategory"].Visibility = [System.Windows.Visibility]::Visible
            $ctrl["CmbProjCategory"].Visibility = [System.Windows.Visibility]::Visible
        } else {
            $ctrl["CmbProjCategory"].Items.Clear()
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
    if ($ctrl["TxtSidebarScheme"]) {
        $ctrl["TxtSidebarScheme"].Text = [string]$rules.schemeName
    }

    Update-ProjectTypeCombo -Rules $rules -KeepText

    Update-CreateFormLayout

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
        $RulesObj = $null,
        [string]$PreviewLabel = ""
    )
    $activeRules = Get-SpecRules
    $r = if ($RulesObj) { $RulesObj } else { $activeRules }
    $fmt = $r.formats
    $v1 = Format-SpecVersion -Major 1 -Minor 0 -Mode "major" -Formats $fmt
    $v1Min = Format-SpecVersion -Major 1 -Minor 1 -Mode "minor" -Formats $fmt
    $vf = if ($fmt.finalTag) { [string]$fmt.finalTag } else { "VF" }
    $today = Format-SpecDate -Formats $fmt
    $sd = if ($fmt.seqDigits) { [int]$fmt.seqDigits } else { 2 }
    $cleanSep = ($fmt.cleanEmptySeparators -ne $false)

    $cats = if ($r.project -and $r.project.categories) { @($r.project.categories | Where-Object { $_ }) } else { @() }
    $catDesc = if ($cats.Count -gt 0) { "按「$($cats -join ' / ')」分开存放" } else { "不分类，平铺存放" }
    $idDigits = if ($r.project -and $r.project.idDigits) { [int]$r.project.idDigits } else { 3 }
    $idPfx = if ($r.project -and $r.project.idPrefix) { [string]$r.project.idPrefix } else { "P" }
    $idEx = $idPfx + (1).ToString("D$idDigits")
    $rootTpl = if ($r.project.folderTemplate) { [string]$r.project.folderTemplate } else { "{PROJECT}" }
    $exFolderName = Expand-SpecTemplate -Template $rootTpl -Vars @{ ID = $idEx; DATE = $today; CLIENT = "吉利"; PROJECT = "银河E8" } -CleanEmptySeparators $cleanSep
    $exFullFolder = if ($cats.Count -gt 0) { "$($cats[0])\$exFolderName" } else { $exFolderName }

    $scanDesc = (@((Get-ScanAppsSpec -Rules $r) | ForEach-Object {
        $extList = if ($_.exts -and @($_.exts).Count -gt 0) { @($_.exts) -join "/" } else { [string]$_.ext }
        "$($_.kind)($extList)"
    }) -join "、")

    if ($ctrl["BadgePresetState"] -and $ctrl["TxtPresetStateBadge"]) {
        if ($PreviewLabel) {
            $ctrl["BadgePresetState"].Background = "#FEF3C7"
            $ctrl["TxtPresetStateBadge"].Foreground = "#92400E"
            $ctrl["TxtPresetStateBadge"].Text = "● 预览中（未生效）"
        } else {
            $ctrl["BadgePresetState"].Background = "#DCFCE7"
            $ctrl["TxtPresetStateBadge"].Foreground = "#166534"
            $ctrl["TxtPresetStateBadge"].Text = "● 当前已生效"
        }
    }

    if ($ctrl["TxtSchemeHeader"]) {
        $ctrl["TxtSchemeHeader"].Text = if ($PreviewLabel) { "预览预设：$PreviewLabel（尚未写入）" } else { "当前规范：$($r.schemeName)" }
    }

    $diffLine = ""
    if ($PreviewLabel) {
        $curCatCount = if ($activeRules.project -and $activeRules.project.categories) { @($activeRules.project.categories).Count } else { 0 }
        $diffLine = "与你现在对比：子目录 $(@($activeRules.folders).Count) 个 → $(@($r.folders).Count) 个 · 大类 $curCatCount 个 → $($cats.Count) 个`r`n"
    }

    $ctrl["TxtRuleSummary"].Text = @"
${diffLine}📁 示例建出目录：$exFullFolder
📂 大类分法：$catDesc
🔢 版本格式：正式版 $v1 ｜ 小版 $v1Min ｜ 终版 $vf
🎬 可扫描工程：$scanDesc（共 $(@($r.folders).Count) 个子目录）
"@.Trim()

    $ctrl["TxtRuleFoldersPreview"].Text = Format-FoldersAsTreeText -Folders @($r.folders) -ExampleRoot $exFullFolder

    $ctrl["LstRuleOverview"].Items.Clear()
    $exPrefix = Get-DefaultFilePrefix -ClientName "吉利" -ProjectName "银河E8" -PrefixMode $fmt.prefixMode
    $exAuthor = if (Get-EffectiveEnableAuthor) { "张三" } else { "" }
    foreach ($nr in @($r.namingRules)) {
        $oVal = if ($nr.defaultContent) { [string]$nr.defaultContent } else { "主片" }
        $vars = @{ P = $exPrefix; O = $oVal; V = $v1; D = $today; A = $exAuthor; R = "1080p"; SEQ = ((1).ToString("D$sd")) }
        $dOut = Expand-SpecTemplate -Template ([string]$nr.dir) -Vars $vars -CleanEmptySeparators $cleanSep
        $fOut = (Expand-SpecTemplate -Template ([string]$nr.template) -Vars $vars -CleanEmptySeparators $cleanSep) + ([string]$nr.defaultExt)
        $appsTxt = if ($nr.targetApps) {
            (@($nr.targetApps) | ForEach-Object {
                switch ($_) {
                    "desktop" { "桌面端" }
                    "ae_save" { "AE保存" }
                    "ae_output" { "AE输出" }
                    "c4d_save" { "CG保存" }
                    "c4d_render" { "CG渲染" }
                    "blender_save" { "BL保存" }
                    "blender_render" { "BL渲染" }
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

    if ($ctrl["BtnUndoPreset"]) {
        $hasBackup = Test-Path -LiteralPath (Join-Path $Script:ToolRoot "rules.backup.json")
        $ctrl["BtnUndoPreset"].IsEnabled = [bool]$hasBackup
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
    $curRules = Get-SpecRules
    $idEnabled = Get-EffectiveEnableProjectId -Config $cfg -Rules $curRules
    $authorEnabled = Get-EffectiveEnableAuthor -Config $cfg

    if ($ctrl["ChkEnableProjId"]) { $ctrl["ChkEnableProjId"].IsChecked = $idEnabled }
    if ($ctrl["ChkEnableAuthor"]) { $ctrl["ChkEnableAuthor"].IsChecked = $authorEnabled }
    if ($ctrl["ChkCfgEnableProjId"]) { $ctrl["ChkCfgEnableProjId"].IsChecked = $idEnabled }
    if ($ctrl["ChkCfgEnableAuthor"]) { $ctrl["ChkCfgEnableAuthor"].IsChecked = $authorEnabled }

    $ctrl["TxtTopAuthor"].Text = $cfg.defaultAuthor
    $ctrl["TxtCreateAuthor"].Text = $cfg.defaultAuthor
    $ctrl["TxtCfgRoot"].Text = $cfg.projectsRoot
    $ctrl["TxtCfgAuthor"].Text = $cfg.defaultAuthor
    $ctrl["TxtProjId"].Text = Get-NextProjectNumber -ProjectsRoot $cfg.projectsRoot
    $ctrl["TxtStartDate"].Text = Format-SpecDate -Formats $curRules.formats
    Update-CreateFormLayout

    if ($cfg.lastProjectPath -and (Test-Path -LiteralPath $cfg.lastProjectPath)) {
        $ctrl["TxtActiveProject"].Text = $cfg.lastProjectPath
    } else {
        $ctrl["TxtActiveProject"].Text = "当前无全局激活项目（AE / C4D / Blender 新建工程需手动选项目）"
    }

    $projects = Get-ManagedProjects -ProjectsRoot $cfg.projectsRoot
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
    $rules = Get-SpecRules
    $idEnabled = Get-EffectiveEnableProjectId -Config $cfg -Rules $rules
    $authorEnabled = Get-EffectiveEnableAuthor -Config $cfg
    $catDir = if ($ctrl["CmbProjCategory"] -and $ctrl["CmbProjCategory"].Visibility -eq [System.Windows.Visibility]::Visible -and $ctrl["CmbProjCategory"].SelectedItem) { [string]$ctrl["CmbProjCategory"].SelectedItem } else { "" }
    $catMode = Get-CategoryMode -CategoryName $catDir -Rules $rules
    $allowClient = ($catMode -ne "personal")

    $id = if ($idEnabled) { $ctrl["TxtProjId"].Text.Trim() } else { "" }
    $dt = $ctrl["TxtStartDate"].Text.Trim()
    $cl = if ($allowClient) { $ctrl["TxtClientName"].Text.Trim() } else { "" }
    $title = if ($ctrl["TxtProjectTitle"]) { $ctrl["TxtProjectTitle"].Text.Trim() } else { "" }
    $typeTag = $ctrl["CmbProjectType"].Text.Trim()
    $incType = [bool]($ctrl["ChkIncludeTypeInFolder"] -and $ctrl["ChkIncludeTypeInFolder"].IsChecked)
    $pn = Get-ComposedProjectSegment -Title $title -TypeTag $typeTag -IncludeType $incType

    if (-not $Script:PrefixEditedManually) {
        $ctrl["TxtFilePrefix"].Text = Get-DefaultFilePrefix -ClientName $cl -ProjectName $pn
    }
    $pre = $ctrl["TxtFilePrefix"].Text.Trim()
    $rawTpl = if ($rules.project.folderTemplate) { [string]$rules.project.folderTemplate } else { "{ID}_{DATE}_{CLIENT}_{PROJECT}" }
    $fTpl = Get-EffectiveProjectFolderTemplate -BaseTemplate $rawTpl -EnableId $idEnabled -AllowClient $allowClient
    $rootPath = if ($cfg.projectsRoot) { [string]$cfg.projectsRoot } else { Get-DefaultProjectsRootPath }
    $baseRoot = if ($catDir) { [System.IO.Path]::Combine($rootPath, $catDir) } else { $rootPath }

    if ($cl -or $pn) {
        $dirName = Expand-SpecTemplate -Template $fTpl -Vars @{ ID = $id; DATE = $dt; CLIENT = $cl; PROJECT = $pn }
        $sampleRule = @($rules.namingRules | Where-Object { $_.targetApps -contains "ae_save" -or $_.targetApps -contains "c4d_save" -or $_.targetApps -contains "blender_save" } | Select-Object -First 1)
        if (-not $sampleRule) { $sampleRule = @($rules.namingRules | Select-Object -First 1) }
        $sampleSuffix = ""
        if ($sampleRule -and $sampleRule[0]) {
            try {
                $exAuthor = if ($authorEnabled) { if ($ctrl["TxtCreateAuthor"].Text.Trim()) { $ctrl["TxtCreateAuthor"].Text.Trim() } else { "署名" } } else { "" }
                $exTarget = Build-StandardTarget -ProjectPath $baseRoot -RuleKey ([string]$sampleRule[0].key) -FilePrefix $pre -ContentName "主片" -VersionTag "" -Author $exAuthor -Resolution "1080p" -OrigExt "" -Rules $rules
                $sampleSuffix = "  （文件如：$($exTarget.FileName)）"
            } catch {}
        }
        $ctrl["TxtPreviewProjPath"].Text = ([System.IO.Path]::Combine($baseRoot, $dirName)) + $sampleSuffix
    } else {
        $clHint = if (-not $allowClient) { "" } elseif ($catMode -eq "media_daily") { "平台(可选)" } elseif ($fTpl -match '\{_CLIENT\}') { "客户(可选)" } else { "客户名称" }
        $projHint = switch ($catMode) {
            "personal" { "作品或练习名" }
            "media_daily" { "选题或作品名" }
            default { "项目或作品名" }
        }
        $dirName = Expand-SpecTemplate -Template $fTpl -Vars @{ ID = $id; DATE = $dt; CLIENT = $clHint; PROJECT = $projHint }
        $ctrl["TxtPreviewProjPath"].Text = [System.IO.Path]::Combine($baseRoot, $dirName)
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
    $author = if (Get-EffectiveEnableAuthor) { $ctrl["TxtTopAuthor"].Text.Trim() } else { "" }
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
    $needActionCount = 0
    $aeTargets = Find-AfterEffectsTargets -ToolRoot $Script:ToolRoot
    if (@($aeTargets).Count -eq 0) {
        [void]$sb.AppendLine("[未检测到] 本机未发现 After Effects 安装目录")
    } else {
        foreach ($t in $aeTargets) {
            if (-not $t.Installed -or -not $t.UpToDate) { $needActionCount++ }
            $state = if (-not $t.Installed) { "[未安装]" } elseif ($t.UpToDate) { "[已安装·最新]" } else { "[已安装·需更新]" }
            [void]$sb.AppendLine("$state AE 面板 ($($t.Name)): $($t.TargetFile)")
        }
    }
    $c4dTargets = Find-Cinema4DTargets -ToolRoot $Script:ToolRoot
    if (@($c4dTargets).Count -eq 0) {
        [void]$sb.AppendLine("[未检测到] 本机未发现 C4D (2023+) 配置或安装目录")
    } else {
        foreach ($t in $c4dTargets) {
            if (-not $t.Installed -or -not $t.UpToDate) { $needActionCount++ }
            $state = if (-not $t.Installed) { "[未安装]" } elseif ($t.UpToDate) { "[已安装·最新]" } else { "[已安装·需更新]" }
            [void]$sb.AppendLine("$state C4D 插件 ($($t.Name)): $($t.TargetFile)")
        }
    }
    $blenderTargets = Find-BlenderTargets -ToolRoot $Script:ToolRoot
    if (@($blenderTargets).Count -eq 0) {
        [void]$sb.AppendLine("[未检测到] 本机未发现 Blender 配置或安装目录")
    } else {
        foreach ($t in $blenderTargets) {
            if (-not $t.Installed -or -not $t.UpToDate) { $needActionCount++ }
            $state = if (-not $t.Installed) { "[未安装]" } elseif ($t.UpToDate) { "[已安装·最新]" } else { "[已安装·需更新]" }
            [void]$sb.AppendLine("$state Blender 插件 ($($t.Name)): $($t.TargetFile)")
        }
    }
    $ctrl["TxtPluginStatus"].Text = $sb.ToString().TrimEnd()

    $cfg = Get-GlobalConfig
    $rootDrive = if ($cfg.projectsRoot) { [System.IO.Path]::GetPathRoot([string]$cfg.projectsRoot) } else { "" }
    $rootOk = [bool]($cfg.projectsRoot -and $rootDrive -and (Test-Path -LiteralPath $rootDrive))

    if ($ctrl["BorderPluginHint"] -and $ctrl["TxtPluginHint"]) {
        if ($needActionCount -gt 0) {
            $ctrl["BorderPluginHint"].Background = "#FEF3C7"
            $ctrl["TxtPluginHint"].Foreground = "#92400E"
            $ctrl["TxtPluginHint"].Text = "⚠️ 检测到 $needActionCount 处插件待安装或更新，建议点左方绿色按钮一键同步"
        } else {
            $ctrl["BorderPluginHint"].Background = "#DCFCE7"
            $ctrl["TxtPluginHint"].Foreground = "#166534"
            $ctrl["TxtPluginHint"].Text = "✅ 所有检测到的 AE / C4D / Blender 插件均为最新"
        }
    }

    if ($ctrl["BorderGuideBar"] -and $ctrl["TxtGuideStatus"]) {
        if (-not $rootOk) {
            $ctrl["BorderGuideBar"].Background = "#FEF3C7"
            $ctrl["BorderGuideBar"].BorderBrush = "#FDE68A"
            $ctrl["TxtGuideStatus"].Foreground = "#92400E"
            $ctrl["TxtGuideStatus"].Text = "👉 请先点「② 设路径与更新插件」设置存在的项目总目录"
        } elseif ($needActionCount -gt 0) {
            $ctrl["BorderGuideBar"].Background = "#FEF3C7"
            $ctrl["BorderGuideBar"].BorderBrush = "#FDE68A"
            $ctrl["TxtGuideStatus"].Foreground = "#92400E"
            $ctrl["TxtGuideStatus"].Text = "👉 检测到 $needActionCount 个软件插件待更新（点「② 设路径与更新插件」去同步）"
        } else {
            $ctrl["BorderGuideBar"].Background = "#EFF6FF"
            $ctrl["BorderGuideBar"].BorderBrush = "#BFDBFE"
            $ctrl["TxtGuideStatus"].Foreground = "#1E40AF"
            $ctrl["TxtGuideStatus"].Text = "✓ 路径与插件已就绪 · 总目录：$($cfg.projectsRoot)"
        }
    }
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

$ctrl["CmbProjCategory"].Add_SelectionChanged({
    if ($Script:IsRefreshing) { return }
    $window.Dispatcher.BeginInvoke([action]{
        Update-ProjectTypeCombo
        Update-CreateFormLayout
        Update-CreatePreview
    }) | Out-Null
})
$ctrl["TxtClientName"].Add_TextChanged({ Update-CreatePreview })
if ($ctrl["TxtProjectTitle"]) { $ctrl["TxtProjectTitle"].Add_TextChanged({ Update-CreatePreview }) }
$ctrl["CmbProjectType"].Add_KeyUp({ Update-CreatePreview })
$ctrl["CmbProjectType"].Add_SelectionChanged({ $window.Dispatcher.BeginInvoke([action]{ Update-CreatePreview }) | Out-Null })
if ($ctrl["ChkIncludeTypeInFolder"]) {
    $ctrl["ChkIncludeTypeInFolder"].Add_Checked({ Update-CreatePreview })
    $ctrl["ChkIncludeTypeInFolder"].Add_Unchecked({ Update-CreatePreview })
}
if ($ctrl["BtnManageTypes"]) {
    $ctrl["BtnManageTypes"].Add_Click({
        $cat = Get-SelectedProjectCategory
        if (Show-CustomTypesDialog -OwnerWindow $window -Category $cat) {
            Update-ProjectTypeCombo -KeepText
            Update-CreatePreview
            $ctrl["TxtStatus"].Text = if ($cat) { "已保存「$cat」分组的作品类型预设。" } else { "已保存自定义作品类型预设。" }
        }
    })
}

function Set-GlobalTogglesAndRefresh {
    param([Nullable[bool]]$EnableId = $null, [Nullable[bool]]$EnableAuthor = $null)
    if ($Script:IsRefreshing) { return }
    $cfg = Get-GlobalConfig
    if ($null -ne $EnableId) { $cfg.enableProjectId = [bool]$EnableId }
    if ($null -ne $EnableAuthor) { $cfg.enableAuthor = [bool]$EnableAuthor }
    Save-GlobalConfig -Config $cfg
    $Script:IsRefreshing = $true
    try {
        $idOn = Get-EffectiveEnableProjectId -Config $cfg
        $auOn = Get-EffectiveEnableAuthor -Config $cfg
        if ($ctrl["ChkEnableProjId"]) { $ctrl["ChkEnableProjId"].IsChecked = $idOn }
        if ($ctrl["ChkCfgEnableProjId"]) { $ctrl["ChkCfgEnableProjId"].IsChecked = $idOn }
        if ($ctrl["ChkEnableAuthor"]) { $ctrl["ChkEnableAuthor"].IsChecked = $auOn }
        if ($ctrl["ChkCfgEnableAuthor"]) { $ctrl["ChkCfgEnableAuthor"].IsChecked = $auOn }
    } finally {
        $Script:IsRefreshing = $false
    }
    Update-CreateFormLayout
    Update-CreatePreview
    Update-RenamePreview
    Load-RuleManagerUI
}

if ($ctrl["ChkEnableProjId"]) {
    $ctrl["ChkEnableProjId"].Add_Checked({ Set-GlobalTogglesAndRefresh -EnableId $true })
    $ctrl["ChkEnableProjId"].Add_Unchecked({ Set-GlobalTogglesAndRefresh -EnableId $false })
}
if ($ctrl["ChkEnableAuthor"]) {
    $ctrl["ChkEnableAuthor"].Add_Checked({ Set-GlobalTogglesAndRefresh -EnableAuthor $true })
    $ctrl["ChkEnableAuthor"].Add_Unchecked({ Set-GlobalTogglesAndRefresh -EnableAuthor $false })
}
if ($ctrl["ChkCfgEnableProjId"]) {
    $ctrl["ChkCfgEnableProjId"].Add_Checked({ Set-GlobalTogglesAndRefresh -EnableId $true })
    $ctrl["ChkCfgEnableProjId"].Add_Unchecked({ Set-GlobalTogglesAndRefresh -EnableId $false })
}
if ($ctrl["ChkCfgEnableAuthor"]) {
    $ctrl["ChkCfgEnableAuthor"].Add_Checked({ Set-GlobalTogglesAndRefresh -EnableAuthor $true })
    $ctrl["ChkCfgEnableAuthor"].Add_Unchecked({ Set-GlobalTogglesAndRefresh -EnableAuthor $false })
}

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
        $rules = Get-SpecRules
        $idEnabled = Get-EffectiveEnableProjectId -Config $cfg -Rules $rules
        $authorEnabled = Get-EffectiveEnableAuthor -Config $cfg
        $catDir = if ($ctrl["CmbProjCategory"] -and $ctrl["CmbProjCategory"].Visibility -eq [System.Windows.Visibility]::Visible -and $ctrl["CmbProjCategory"].SelectedItem) { [string]$ctrl["CmbProjCategory"].SelectedItem } else { "" }
        $catMode = Get-CategoryMode -CategoryName $catDir -Rules $rules
        $allowClient = ($catMode -ne "personal")

        $title = if ($ctrl["TxtProjectTitle"]) { $ctrl["TxtProjectTitle"].Text.Trim() } else { "" }
        $typeTag = $ctrl["CmbProjectType"].Text.Trim()
        $incType = [bool]($ctrl["ChkIncludeTypeInFolder"] -and $ctrl["ChkIncludeTypeInFolder"].IsChecked)
        $clientVal = if ($allowClient) { $ctrl["TxtClientName"].Text.Trim() } else { "" }
        $projSegment = Get-ComposedProjectSegment -Title $title -TypeTag $typeTag -IncludeType $incType
        if (-not $projSegment -and $typeTag) {
            if ($clientVal) {
                $projSegment = $typeTag
            } else {
                throw "请填写「作品 / 选题名称」（例如：MacBook开箱、产品主视觉），以免文件夹仅出现「$typeTag」显得太宽泛。"
            }
        }
        if (-not $projSegment) {
            throw "请填写「作品 / 选题名称」！"
        }

        $Script:PrefixEditedManually = $false
        $projIdVal = if ($idEnabled) { $ctrl["TxtProjId"].Text.Trim() } else { "" }
        $authorVal = if ($authorEnabled) { $ctrl["TxtCreateAuthor"].Text.Trim() } else { "" }
        $newPath = New-StandardProject `
            -ProjectsRoot $cfg.projectsRoot `
            -ProjectId $projIdVal `
            -StartDate $ctrl["TxtStartDate"].Text.Trim() `
            -ClientName $clientVal `
            -ProjectName $projSegment `
            -FilePrefix $ctrl["TxtFilePrefix"].Text.Trim() `
            -Author $authorVal `
            -Category $catDir `
            -EnableId $idEnabled `
            -AllowClient $allowClient
        $ctrl["TxtClientName"].Text = ""
        if ($ctrl["TxtProjectTitle"]) { $ctrl["TxtProjectTitle"].Text = "" }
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
    $ctrl["TxtStatus"].Text = "已取消全局激活项目（AE / C4D / Blender 已归档工程仍自动识别，新建工程需手动选项目）"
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

# Tab 4 events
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
    if ($ctrl["ChkCfgEnableProjId"]) { $cfg.enableProjectId = [bool]$ctrl["ChkCfgEnableProjId"].IsChecked }
    if ($ctrl["ChkCfgEnableAuthor"]) { $cfg.enableAuthor = [bool]$ctrl["ChkCfgEnableAuthor"].IsChecked }
    Save-GlobalConfig -Config $cfg
    Refresh-AllUI
    Load-RuleManagerUI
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

# Tab 5: Rule Center & AI Customization events
$ctrl["BtnCopyAiPrompt"].Add_Click({
    $prompt = Get-AiRuleArchitectPrompt -ToolRoot $Script:ToolRoot
    [System.Windows.Clipboard]::SetText($prompt)
    $ctrl["TxtStatus"].Text = "已复制 AI 规范定制指令，直接粘贴给 WorkBuddy / Antigravity / Cursor 即可。"
    [System.Windows.MessageBox]::Show("已复制 AI 规范定制指令到剪贴板！`n`n你可以直接粘贴给本机 AI 工具（WorkBuddy / Antigravity / Cursor 等）：`n• AI 会先像同行搭档一样陪你分析自己的文件夹边界和命名流派；`n• 你点头确认后，AI 会生成《项目规范手册.md》与 rules.json，让本工具适配你的习惯。`n`n完成后回来点一下「重新加载规范」即可。", "已复制", "OK", "Information")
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
    Sync-RulePresetsDropdown
    $ctrl["TxtStatus"].Text = "已从 rules.json 重新加载规范，桌面端已即时同步。"
})

$ctrl["CmbRulePresets"].Add_SelectionChanged({
    if ($Script:SuppressPresetComboEvent) { return }
    $sel = $ctrl["CmbRulePresets"].SelectedItem
    if (-not $sel) { return }
    $idx = $ctrl["CmbRulePresets"].SelectedIndex
    $isCurrentActive = ($idx -eq $Script:ActivePresetIndex) -or ($sel.Tag -is [string] -and $sel.Tag -eq "CURRENT_CUSTOM")
    if ($isCurrentActive) {
        Load-RuleManagerUI
        if ($ctrl["BtnApplyPreset"]) { $ctrl["BtnApplyPreset"].IsEnabled = $false }
        $ctrl["TxtStatus"].Text = "正在显示当前已生效的方案：$($sel.Content)"
    } else {
        if (-not $sel.Tag) { return }
        $label = if ($sel.Tag.schemeName) { [string]$sel.Tag.schemeName } else { [string]$sel.Content }
        Load-RuleManagerUI -RulesObj $sel.Tag -PreviewLabel $label
        if ($ctrl["BtnApplyPreset"]) { $ctrl["BtnApplyPreset"].IsEnabled = $true }
        $ctrl["TxtStatus"].Text = "正在预览预设【$label】——下方目录树和示例只是预览，还没有修改任何文件。"
    }
})

$ctrl["BtnApplyPreset"].Add_Click({
    $sel = $ctrl["CmbRulePresets"].SelectedItem
    if (-not $sel) { return }
    $idx = $ctrl["CmbRulePresets"].SelectedIndex
    $isCurrentActive = ($idx -eq $Script:ActivePresetIndex) -or ($sel.Tag -is [string] -and $sel.Tag -eq "CURRENT_CUSTOM")
    if ($isCurrentActive) {
        $ctrl["TxtStatus"].Text = "现在选中的就是当前已生效的方案，无需重复应用。"
        return
    }
    if (-not $sel.Tag) { return }
    $ans = [System.Windows.MessageBox]::Show(
        "确定把当前规范切换为【$($sel.Content)】吗？`r`n`r`n当前规则会先自动备份为 rules.backup.json，点「撤销上次切换」可以随时退回。",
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
        Sync-RulePresetsDropdown
        $ctrl["TxtStatus"].Text = "已切换到预设【$($sel.Content)】，并已备份切换前的规范（可点「撤销上次切换」退回）。"
    }
})

$ctrl["BtnUndoPreset"].Add_Click({
    $backupPath = Join-Path $Script:ToolRoot "rules.backup.json"
    if (-not (Test-Path -LiteralPath $backupPath)) {
        $ctrl["TxtStatus"].Text = "没有可撤销的记录（还没切换或导入过方案）。"
        return
    }
    $ans = [System.Windows.MessageBox]::Show(
        "确定退回到上一次切换前的规范吗？", "撤销切换", "YesNo", "Question")
    if ($ans -eq "Yes") {
        Copy-Item -LiteralPath $backupPath -Destination (Get-SpecRulesPath -ToolRoot $Script:ToolRoot) -Force
        Load-RuleManagerUI
        Refresh-RulesBindings
        Refresh-AllUI
        Sync-RulePresetsDropdown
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
            $rulesPath = Get-SpecRulesPath -ToolRoot $Script:ToolRoot
            if (Test-Path -LiteralPath $rulesPath) {
                Copy-Item -LiteralPath $rulesPath -Destination (Join-Path $Script:ToolRoot "rules.backup.json") -Force
            }
            Save-SpecRules -RulesObj $imp -ToolRoot $Script:ToolRoot
            Load-RuleManagerUI
            Refresh-RulesBindings
            Refresh-AllUI
            Sync-RulePresetsDropdown
            $ctrl["TxtStatus"].Text = "已导入规范方案：$($ofd.FileName)（原方案已备份，可撤销）"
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
    $ans = [System.Windows.MessageBox]::Show("确定要将目录树与命名规则恢复为出厂默认规范吗？`r`n`r`n当前规则会先自动备份为 rules.backup.json。", "恢复默认规范", "YesNo", "Question")
    if ($ans -eq "Yes") {
        $rulesPath = Get-SpecRulesPath -ToolRoot $Script:ToolRoot
        if (Test-Path -LiteralPath $rulesPath) {
            Copy-Item -LiteralPath $rulesPath -Destination (Join-Path $Script:ToolRoot "rules.backup.json") -Force
        }
        Reset-SpecRules -ToolRoot $Script:ToolRoot | Out-Null
        Load-RuleManagerUI
        Refresh-RulesBindings
        Refresh-AllUI
        Sync-RulePresetsDropdown
        $ctrl["TxtStatus"].Text = "已恢复默认规范模板（原规则已备份，可点「撤销上次切换」退回）。"
    }
})

Refresh-AllUI
if ($StartTab -ge 0 -and $StartTab -lt $ctrl["MainTabs"].Items.Count) {
    $ctrl["MainTabs"].SelectedIndex = $StartTab
    if ($navButtons[$StartTab]) { $navButtons[$StartTab].IsChecked = $true }
}
if ($CaptureDir) {
    New-Item -ItemType Directory -Path $CaptureDir -Force | Out-Null
    $w = 1040; $h = 760
    $rootEl = $window.Content
    $size = New-Object System.Windows.Size($w, $h)
    $rect = New-Object System.Windows.Rect(0, 0, $w, $h)
    if ($ctrl["TxtClientName"]) { $ctrl["TxtClientName"].Text = "Apple" }
    if ($ctrl["TxtProjectTitle"]) { $ctrl["TxtProjectTitle"].Text = "新品发布" }
    Update-CreatePreview
    foreach ($tabIdx in @(0, 4)) {
        $ctrl["MainTabs"].SelectedIndex = $tabIdx
        $window.Dispatcher.Invoke([System.Windows.Threading.DispatcherPriority]::Background, [action]{})
        $rootEl.Measure($size)
        $rootEl.Arrange($rect)
        $rootEl.UpdateLayout()
        $rtb = New-Object System.Windows.Media.Imaging.RenderTargetBitmap($w, $h, 96, 96, [System.Windows.Media.PixelFormats]::Pbgra32)
        $rtb.Render($rootEl)
        $enc = New-Object System.Windows.Media.Imaging.PngBitmapEncoder
        $enc.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create($rtb))
        $outPath = Join-Path $CaptureDir ("tab{0}.png" -f ($tabIdx + 1))
        $fs = [System.IO.File]::Create($outPath)
        try { $enc.Save($fs) } finally { $fs.Close() }
        Write-Output "CAPTURED:$outPath"
    }
    return
}
if ($VerifyOnly) {
    $ctrl["TxtClientName"].Text = "Apple"
    if ($ctrl["TxtProjectTitle"]) { $ctrl["TxtProjectTitle"].Text = "新品发布" }
    $ctrl["CmbProjectType"].Text = "宣传片"
    Update-CreatePreview
    $nonEmptyPreviewOk = $ctrl["TxtPreviewProjPath"].Text.Contains("Apple") -and $ctrl["TxtPreviewProjPath"].Text.Contains("新品发布")

    # Test Category mode switching (commercial vs personal)
    $personalOk = $true
    $pIdx = -1
    for ($ci = 0; $ci -lt $ctrl["CmbProjCategory"].Items.Count; $ci++) {
        $cn = [string]$ctrl["CmbProjCategory"].Items[$ci]
        if ((Get-CategoryMode -CategoryName $cn) -eq "personal") { $pIdx = $ci; break }
    }
    $typeSigBefore = (@($ctrl["CmbProjectType"].Items) | ForEach-Object { [string]$_.Content }) -join "|"
    $typeSigAfter = ""
    if ($pIdx -ge 0) {
        $ctrl["CmbProjCategory"].SelectedIndex = $pIdx
        $window.Dispatcher.Invoke([System.Windows.Threading.DispatcherPriority]::Background, [action]{})
        Update-CreateFormLayout
        Update-CreatePreview
        $personalOk = ($ctrl["TxtClientName"].Visibility -eq [System.Windows.Visibility]::Collapsed) -and (-not $ctrl["TxtPreviewProjPath"].Text.Contains("Apple"))
        # 必须在切回原分组之前取样，否则前后两份一样，断言等于没写
        $typeSigAfter = (@($ctrl["CmbProjectType"].Items) | ForEach-Object { [string]$_.Content }) -join "|"
        $ctrl["CmbProjCategory"].SelectedIndex = 0
        $window.Dispatcher.Invoke([System.Windows.Threading.DispatcherPriority]::Background, [action]{})
        Update-CreateFormLayout
    }
    # 切分组后作品类型清单必须跟着换；只有规范确实按分组配了类型时才断言
    $typeRules = Get-SpecRules
    if ($typeRules.project -and $typeRules.project.defaultProjectTypesByCategory) {
        if ((-not $typeSigBefore) -or (-not $typeSigAfter) -or ($typeSigBefore -eq $typeSigAfter)) {
            throw "切分组后作品类型没有跟着换：before=[$typeSigBefore] after=[$typeSigAfter]"
        }
    }

    $ctrl["TxtClientName"].Text = ""
    if ($ctrl["TxtProjectTitle"]) { $ctrl["TxtProjectTitle"].Text = "" }
    Update-CreatePreview

    # Test Preset dropdown: active scheme selected initially (BtnApplyPreset false), switch to another (BtnApplyPreset true), switch back (false)
    $activeIdx = if ($Script:ActivePresetIndex -ge 0) { $Script:ActivePresetIndex } else { 0 }
    $altIdx = if ($activeIdx -eq 0 -and $ctrl["CmbRulePresets"].Items.Count -gt 1) { 1 } else { 0 }
    $initDisabledOk = (-not $ctrl["BtnApplyPreset"].IsEnabled) -and ($ctrl["CmbRulePresets"].SelectedIndex -eq $activeIdx)
    $ctrl["CmbRulePresets"].SelectedIndex = $altIdx
    $window.Dispatcher.Invoke([System.Windows.Threading.DispatcherPriority]::Background, [action]{})
    $previewTreeOk = $ctrl["TxtRuleFoldersPreview"].Text.Contains("├─") -or $ctrl["TxtRuleFoldersPreview"].Text.Contains("└─")
    $previewEnabledOk = $ctrl["BtnApplyPreset"].IsEnabled
    $ctrl["CmbRulePresets"].SelectedIndex = $activeIdx
    $window.Dispatcher.Invoke([System.Windows.Threading.DispatcherPriority]::Background, [action]{})
    $backDisabledOk = (-not $ctrl["BtnApplyPreset"].IsEnabled)
    Write-Output ("EXE_GUI_VERIFY_OK:" + $ctrl["MainTabs"].Items.Count + ":" + $initDisabledOk + ":" + $previewEnabledOk + ":" + $backDisabledOk + ":" + $previewTreeOk + ":" + $nonEmptyPreviewOk + ":" + $personalOk)
    return
}
$window.ShowDialog() | Out-Null
