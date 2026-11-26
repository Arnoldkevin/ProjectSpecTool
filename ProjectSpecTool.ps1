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

[xml]$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="项目规范助手 - AE / C4D / 交付归档工具"
        Height="740" Width="880" MinHeight="660" MinWidth="780"
        WindowStartupLocation="CenterScreen"
        Background="#F4F6F9" FontFamily="Microsoft YaHei UI" FontSize="13">
    <Window.Resources>
        <Style TargetType="Button">
            <Setter Property="Padding" Value="12,6"/>
            <Setter Property="Margin" Value="4"/>
            <Setter Property="Background" Value="#2563EB"/>
            <Setter Property="Foreground" Value="White"/>
            <Setter Property="BorderThickness" Value="0"/>
            <Setter Property="Cursor" Value="Hand"/>
        </Style>
        <Style x:Key="SecondaryBtn" TargetType="Button">
            <Setter Property="Padding" Value="10,6"/>
            <Setter Property="Margin" Value="4"/>
            <Setter Property="Background" Value="#E2E8F0"/>
            <Setter Property="Foreground" Value="#1E293B"/>
            <Setter Property="BorderThickness" Value="0"/>
            <Setter Property="Cursor" Value="Hand"/>
        </Style>
        <Style x:Key="GreenBtn" TargetType="Button">
            <Setter Property="Padding" Value="12,6"/>
            <Setter Property="Margin" Value="4"/>
            <Setter Property="Background" Value="#16A34A"/>
            <Setter Property="Foreground" Value="White"/>
            <Setter Property="BorderThickness" Value="0"/>
            <Setter Property="Cursor" Value="Hand"/>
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
            <!-- Tab 1: New / Link Project -->
            <TabItem Header="  1. 新建 / 关联项目  ">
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
                                </Grid.RowDefinitions>
                                <Grid.ColumnDefinitions>
                                    <ColumnDefinition Width="105"/>
                                    <ColumnDefinition Width="*"/>
                                    <ColumnDefinition Width="105"/>
                                    <ColumnDefinition Width="*"/>
                                </Grid.ColumnDefinitions>

                                <TextBlock Grid.Row="0" Grid.Column="0" Text="项目编号：" VerticalAlignment="Center" Margin="0,5"/>
                                <StackPanel Grid.Row="0" Grid.Column="1" Orientation="Horizontal" Margin="0,5,12,5">
                                    <TextBox x:Name="TxtProjId" Width="90"/>
                                    <Button x:Name="BtnRefreshId" Content="自动检测" Style="{StaticResource SecondaryBtn}" Margin="6,0,0,0"/>
                                </StackPanel>

                                <TextBlock Grid.Row="0" Grid.Column="2" Text="启动日期：" VerticalAlignment="Center" Margin="0,5"/>
                                <TextBox Grid.Row="0" Grid.Column="3" x:Name="TxtStartDate" Margin="0,5"/>

                                <TextBlock Grid.Row="1" Grid.Column="0" Text="客户名称：" VerticalAlignment="Center" Margin="0,5"/>
                                <TextBox Grid.Row="1" Grid.Column="1" x:Name="TxtClientName" Margin="0,5,12,5"/>

                                <TextBlock Grid.Row="1" Grid.Column="2" Text="项目类型：" VerticalAlignment="Center" Margin="0,5"/>
                                <ComboBox Grid.Row="1" Grid.Column="3" x:Name="CmbProjectType" IsEditable="True" Margin="0,5" ToolTip="可下拉选择或直接输入，如：企业宣传片、片头、片尾、三维动画">
                                    <ComboBoxItem Content="企业宣传片"/>
                                    <ComboBoxItem Content="产品宣传片"/>
                                    <ComboBoxItem Content="片头"/>
                                    <ComboBoxItem Content="片尾"/>
                                    <ComboBoxItem Content="三维动画"/>
                                    <ComboBoxItem Content="发布会主视觉"/>
                                    <ComboBoxItem Content="短视频"/>
                                </ComboBox>

                                <TextBlock Grid.Row="2" Grid.Column="0" Text="文件前缀(短名)：" VerticalAlignment="Center" Margin="0,5"/>
                                <TextBox Grid.Row="2" Grid.Column="1" x:Name="TxtFilePrefix" Margin="0,5,12,5" ToolTip="每个工程和成片文件名最前面的短名称（自动拼接，不满意可微调）"/>

                                <TextBlock Grid.Row="2" Grid.Column="2" Text="制作人署名：" VerticalAlignment="Center" Margin="0,5"/>
                                <TextBox Grid.Row="2" Grid.Column="3" x:Name="TxtCreateAuthor" Margin="0,5"/>

                                <TextBlock Grid.Row="3" Grid.Column="0" Text="生成预览：" VerticalAlignment="Center" Foreground="#64748B" Margin="0,5"/>
                                <TextBlock Grid.Row="3" Grid.Column="1" Grid.ColumnSpan="3" x:Name="TxtPreviewProjPath" Foreground="#2563EB" VerticalAlignment="Center" TextWrapping="Wrap" Margin="0,5"/>

                                <StackPanel Grid.Row="4" Grid.Column="1" Grid.ColumnSpan="3" Orientation="Horizontal" Margin="0,8,0,0">
                                    <Button x:Name="BtnCreateProject" Content="一键创建项目文件夹 + 门牌" Style="{StaticResource GreenBtn}"/>
                                    <TextBlock Text="包含 01~08 全套目录、00_测试草稿 及 03_AE合成工程\06_AE渲染输出" VerticalAlignment="Center" Foreground="#64748B" FontSize="11" Margin="8,0,0,0"/>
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
            <TabItem Header="  2. 工程总览与备忘(★)  ">
                <Grid Margin="14">
                    <Grid.RowDefinitions>
                        <RowDefinition Height="Auto"/>
                        <RowDefinition Height="Auto"/>
                        <RowDefinition Height="2*" MinHeight="150"/>
                        <RowDefinition Height="6"/>
                        <RowDefinition Height="1*" MinHeight="120"/>
                    </Grid.RowDefinitions>

                    <Border Grid.Row="0" Background="#EFF6FF" CornerRadius="4" Padding="8,6" Margin="0,0,0,8">
                        <TextBlock Text="不改原工程文件名、不移动文件夹位置，仅在工具内部标注工程等级（★主工程 / ☆重点 / 测试）和详细多行备注，AE 与 C4D 插件会自动同步读取。" Foreground="#1E40AF" FontSize="12" TextWrapping="Wrap"/>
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
                        <ComboBox Grid.Column="4" x:Name="CmbKindFilter" Width="96" Margin="0,0,8,0"/>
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
            <TabItem Header="  3. 文件改名与归档（拖拽 / 复制）  ">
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
            <TabItem Header="  4. 软件插件状态 &amp; 全局设置  ">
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

                        <GroupBox Header="AE &amp; C4D 已安装的自动化脚本状态" Padding="10">
                            <StackPanel>
                                <StackPanel Orientation="Horizontal" Margin="0,0,0,8">
                                    <Button x:Name="BtnInstallPlugins" Content="一键安装 / 更新 AE &amp; C4D 插件" Style="{StaticResource GreenBtn}"/>
                                    <Button x:Name="BtnRefreshPlugins" Content="刷新检测" Style="{StaticResource SecondaryBtn}"/>
                                </StackPanel>
                                <TextBlock x:Name="TxtPluginStatus" TextWrapping="Wrap" FontFamily="Consolas" Background="#F8FAFC" Padding="10"/>
                                <TextBlock Text="使用提示：&#x0a;• After Effects：在顶部菜单【窗口(Window)】最下方打开【项目规范助手.jsx】，停靠在工作区即可（如安装在 Program Files 下，安装插件时会申请管理员权限）。&#x0a;• Cinema 4D (2023 ~ 2026)：在顶部菜单【扩展(Extensions)】里打开【项目规范助手】插件面板，可直接停靠到工作区布局中。" Foreground="#475569" TextWrapping="Wrap" Margin="0,8,0,0"/>
                            </StackPanel>
                        </GroupBox>
                    </StackPanel>
                </ScrollViewer>
            </TabItem>

            <!-- Tab 5: Rules Template Manager -->
            <TabItem Header="  5. 规则模板管理  ">
                <Grid Margin="12">
                    <Grid.RowDefinitions>
                        <RowDefinition Height="Auto"/>
                        <RowDefinition Height="*"/>
                    </Grid.RowDefinitions>

                    <Border Grid.Row="0" Background="White" BorderBrush="#E2E8F0" BorderThickness="1" CornerRadius="6" Padding="8" Margin="0,0,0,8">
                        <Grid>
                            <Grid.RowDefinitions>
                                <RowDefinition Height="Auto"/>
                                <RowDefinition Height="Auto"/>
                            </Grid.RowDefinitions>
                            <Grid Grid.Row="0" Margin="0,0,0,6">
                                <Grid.ColumnDefinitions>
                                    <ColumnDefinition Width="Auto"/>
                                    <ColumnDefinition Width="*"/>
                                    <ColumnDefinition Width="Auto"/>
                                    <ColumnDefinition Width="180"/>
                                    <ColumnDefinition Width="Auto"/>
                                </Grid.ColumnDefinitions>
                                <TextBlock Grid.Column="0" Text="当前规范：" VerticalAlignment="Center" FontWeight="SemiBold"/>
                                <TextBox Grid.Column="1" x:Name="TxtRuleSchemeName" Margin="6,0,10,0"/>
                                <TextBlock Grid.Column="2" Text="行业预设：" VerticalAlignment="Center"/>
                                <ComboBox Grid.Column="3" x:Name="CmbRulePresets" Margin="4,0,4,0"/>
                                <Button Grid.Column="4" x:Name="BtnLoadPreset" Content="加载预设" Style="{StaticResource SecondaryBtn}"/>
                            </Grid>
                            <StackPanel Grid.Row="1" Orientation="Horizontal">
                                <Button x:Name="BtnSaveRules" Content="保存规范到 rules.json" Style="{StaticResource GreenBtn}"/>
                                <Button x:Name="BtnImportRules" Content="导入方案..." Style="{StaticResource SecondaryBtn}"/>
                                <Button x:Name="BtnExportRules" Content="导出方案..." Style="{StaticResource SecondaryBtn}"/>
                                <Button x:Name="BtnResetRules" Content="恢复出厂默认" Style="{StaticResource SecondaryBtn}"/>
                                <TextBlock Text="保存后桌面端、AE 面板与 C4D 插件将按此规则同步生效（AE 按钮可在点「刷新」后自动重建）。" VerticalAlignment="Center" Foreground="#64748B" FontSize="11" Margin="8,0,0,0"/>
                            </StackPanel>
                        </Grid>
                    </Border>

                    <Grid Grid.Row="1">
                        <Grid.ColumnDefinitions>
                            <ColumnDefinition Width="345"/>
                            <ColumnDefinition Width="10"/>
                            <ColumnDefinition Width="*"/>
                        </Grid.ColumnDefinitions>

                        <GroupBox Grid.Column="0" Header="项目结构、格式与目录树" Padding="8">
                            <ScrollViewer VerticalScrollBarVisibility="Auto">
                                <StackPanel>
                                    <Grid Margin="0,0,0,6">
                                        <Grid.ColumnDefinitions>
                                            <ColumnDefinition Width="68"/>
                                            <ColumnDefinition Width="55"/>
                                            <ColumnDefinition Width="68"/>
                                            <ColumnDefinition Width="*"/>
                                        </Grid.ColumnDefinitions>
                                        <TextBlock Grid.Column="0" Text="编号前缀：" VerticalAlignment="Center"/>
                                        <TextBox Grid.Column="1" x:Name="TxtRuleIdPrefix" Margin="0,0,8,0"/>
                                        <TextBlock Grid.Column="2" Text="编号位数：" VerticalAlignment="Center"/>
                                        <TextBox Grid.Column="3" x:Name="TxtRuleIdDigits"/>
                                    </Grid>
                                    <TextBlock Text="项目根文件夹模板（{ID} {DATE} {CLIENT} {PROJECT}）：" FontSize="11" Foreground="#475569"/>
                                    <TextBox x:Name="TxtRuleFolderTpl" Margin="0,2,0,6"/>

                                    <Border Background="#F8FAFC" BorderBrush="#E2E8F0" BorderThickness="1" CornerRadius="4" Padding="6" Margin="0,0,0,6">
                                        <StackPanel>
                                            <TextBlock Text="格式规范（日期 / 版本号 / 序号）：" FontSize="11" FontWeight="SemiBold" Foreground="#334155" Margin="0,0,0,4"/>
                                            <Grid Margin="0,0,0,4">
                                                <Grid.ColumnDefinitions>
                                                    <ColumnDefinition Width="58"/>
                                                    <ColumnDefinition Width="*"/>
                                                    <ColumnDefinition Width="58"/>
                                                    <ColumnDefinition Width="55"/>
                                                </Grid.ColumnDefinitions>
                                                <TextBlock Grid.Column="0" Text="日期格式:" VerticalAlignment="Center" FontSize="11"/>
                                                <ComboBox Grid.Column="1" x:Name="CmbFmtDate" IsEditable="True" Margin="0,0,6,0">
                                                    <ComboBoxItem Content="yyyyMMdd"/>
                                                    <ComboBoxItem Content="yyMMdd"/>
                                                    <ComboBoxItem Content="yyyy-MM-dd"/>
                                                </ComboBox>
                                                <TextBlock Grid.Column="2" Text="序号位数:" VerticalAlignment="Center" FontSize="11"/>
                                                <TextBox Grid.Column="3" x:Name="TxtFmtSeqDigits"/>
                                            </Grid>
                                            <Grid Margin="0,0,0,4">
                                                <Grid.ColumnDefinitions>
                                                    <ColumnDefinition Width="58"/>
                                                    <ColumnDefinition Width="42"/>
                                                    <ColumnDefinition Width="45"/>
                                                    <ColumnDefinition Width="36"/>
                                                    <ColumnDefinition Width="45"/>
                                                    <ColumnDefinition Width="36"/>
                                                    <ColumnDefinition Width="*"/>
                                                </Grid.ColumnDefinitions>
                                                <TextBlock Grid.Column="0" Text="版号前缀:" VerticalAlignment="Center" FontSize="11"/>
                                                <TextBox Grid.Column="1" x:Name="TxtFmtVerPrefix" Margin="0,0,4,0"/>
                                                <TextBlock Grid.Column="2" Text="位数:" VerticalAlignment="Center" FontSize="11"/>
                                                <TextBox Grid.Column="3" x:Name="TxtFmtVerDigits" Margin="0,0,4,0"/>
                                                <TextBlock Grid.Column="4" Text="小版:" VerticalAlignment="Center" FontSize="11"/>
                                                <TextBox Grid.Column="5" x:Name="TxtFmtMinorSep" Margin="0,0,4,0" ToolTip="小版本连接符，如 _ 或 ."/>
                                                <TextBox Grid.Column="6" x:Name="TxtFmtFinalTag" ToolTip="终版标签，如 VF / FINAL / Master"/>
                                            </Grid>
                                            <Grid>
                                                <Grid.ColumnDefinitions>
                                                    <ColumnDefinition Width="58"/>
                                                    <ColumnDefinition Width="*"/>
                                                    <ColumnDefinition Width="Auto"/>
                                                </Grid.ColumnDefinitions>
                                                <TextBlock Grid.Column="0" Text="前缀规则:" VerticalAlignment="Center" FontSize="11"/>
                                                <ComboBox Grid.Column="1" x:Name="CmbFmtPrefixMode" Margin="0,0,6,0">
                                                    <ComboBoxItem Content="智能简写(客户+类型)" Tag="smart_cn"/>
                                                    <ComboBoxItem Content="客户+项目全称" Tag="client_project"/>
                                                    <ComboBoxItem Content="仅项目名" Tag="project_only"/>
                                                    <ComboBoxItem Content="仅客户名" Tag="client_only"/>
                                                </ComboBox>
                                                <CheckBox Grid.Column="2" x:Name="ChkFmtCleanSep" Content="自动清多余_" VerticalAlignment="Center" FontSize="11"/>
                                            </Grid>
                                        </StackPanel>
                                    </Border>

                                    <Grid Margin="0,0,0,4">
                                        <Grid.ColumnDefinitions>
                                            <ColumnDefinition Width="*"/>
                                            <ColumnDefinition Width="110"/>
                                        </Grid.ColumnDefinitions>
                                        <TextBlock Grid.Column="0" Text="工程扫描类型（格式：标识|显示名|目录|扩展名）：" FontSize="11" Foreground="#475569" VerticalAlignment="Center"/>
                                        <TextBox Grid.Column="1" x:Name="TxtRuleDraftFolder" ToolTip="草稿子目录名，如 00_测试草稿"/>
                                    </Grid>
                                    <TextBox x:Name="TxtRuleScanApps" Height="64" AcceptsReturn="True" TextWrapping="NoWrap" VerticalScrollBarVisibility="Auto" VerticalContentAlignment="Top" FontFamily="Consolas" FontSize="11" Margin="0,0,0,6"/>
                                    <TextBlock Text="项目子目录树（每行一个相对路径）：" FontSize="11" Foreground="#475569" Margin="0,0,0,3"/>
                                    <TextBox x:Name="TxtRuleFolders" Height="150" AcceptsReturn="True" TextWrapping="NoWrap" VerticalScrollBarVisibility="Auto" HorizontalScrollBarVisibility="Auto" VerticalContentAlignment="Top" FontFamily="Consolas" FontSize="11"/>
                                </StackPanel>
                            </ScrollViewer>
                        </GroupBox>

                        <GroupBox Grid.Column="2" Header="文件命名与输出规则模板（可自由增删排序，驱动桌面/AE/C4D）" Padding="8">
                            <Grid>
                                <Grid.RowDefinitions>
                                    <RowDefinition Height="Auto"/>
                                    <RowDefinition Height="120"/>
                                    <RowDefinition Height="Auto"/>
                                    <RowDefinition Height="*"/>
                                </Grid.RowDefinitions>
                                <StackPanel Grid.Row="0" Orientation="Horizontal" Margin="0,0,0,4">
                                    <Button x:Name="BtnAddRule" Content="+ 新增规则" Style="{StaticResource GreenBtn}" Padding="8,4" Margin="2"/>
                                    <Button x:Name="BtnDupRule" Content="复制" Style="{StaticResource SecondaryBtn}" Padding="8,4" Margin="2"/>
                                    <Button x:Name="BtnDelRule" Content="删除" Style="{StaticResource SecondaryBtn}" Padding="8,4" Margin="2"/>
                                    <Button x:Name="BtnMoveRuleUp" Content="↑ 上移" Style="{StaticResource SecondaryBtn}" Padding="8,4" Margin="2"/>
                                    <Button x:Name="BtnMoveRuleDown" Content="↓ 下移" Style="{StaticResource SecondaryBtn}" Padding="8,4" Margin="2"/>
                                </StackPanel>
                                <ListBox Grid.Row="1" x:Name="LstNamingRules" BorderBrush="#CBD5E1" BorderThickness="1" Margin="0,0,0,6"/>
                                <StackPanel Grid.Row="2" Orientation="Horizontal" Margin="0,0,0,6">
                                    <TextBlock Text="点击插入：" VerticalAlignment="Center" FontSize="11" Foreground="#475569" Margin="0,0,4,0"/>
                                    <Button x:Name="BtnTokP" Content="{}{P}前缀" Style="{StaticResource SecondaryBtn}" Padding="5,2" Margin="1" FontSize="11"/>
                                    <Button x:Name="BtnTokO" Content="{}{O}内容" Style="{StaticResource SecondaryBtn}" Padding="5,2" Margin="1" FontSize="11"/>
                                    <Button x:Name="BtnTokV" Content="{}{V}版本" Style="{StaticResource SecondaryBtn}" Padding="5,2" Margin="1" FontSize="11"/>
                                    <Button x:Name="BtnTokD" Content="{}{D}日期" Style="{StaticResource SecondaryBtn}" Padding="5,2" Margin="1" FontSize="11"/>
                                    <Button x:Name="BtnTokA" Content="{}{A}署名" Style="{StaticResource SecondaryBtn}" Padding="5,2" Margin="1" FontSize="11"/>
                                    <Button x:Name="BtnTokR" Content="{}{R}分辨率" Style="{StaticResource SecondaryBtn}" Padding="5,2" Margin="1" FontSize="11"/>
                                    <Button x:Name="BtnTokSEQ" Content="{}{SEQ}序号" Style="{StaticResource SecondaryBtn}" Padding="5,2" Margin="1" FontSize="11"/>
                                </StackPanel>
                                <ScrollViewer Grid.Row="3" VerticalScrollBarVisibility="Auto">
                                    <Grid>
                                        <Grid.RowDefinitions>
                                            <RowDefinition Height="Auto"/>
                                            <RowDefinition Height="Auto"/>
                                            <RowDefinition Height="Auto"/>
                                            <RowDefinition Height="Auto"/>
                                            <RowDefinition Height="Auto"/>
                                            <RowDefinition Height="Auto"/>
                                            <RowDefinition Height="Auto"/>
                                            <RowDefinition Height="Auto"/>
                                            <RowDefinition Height="Auto"/>
                                        </Grid.RowDefinitions>
                                        <Grid.ColumnDefinitions>
                                            <ColumnDefinition Width="95"/>
                                            <ColumnDefinition Width="*"/>
                                        </Grid.ColumnDefinitions>

                                        <TextBlock Grid.Row="0" Grid.Column="0" Text="规则标识：" VerticalAlignment="Center" Margin="0,3"/>
                                        <Grid Grid.Row="0" Grid.Column="1" Margin="0,3">
                                            <Grid.ColumnDefinitions>
                                                <ColumnDefinition Width="125"/>
                                                <ColumnDefinition Width="65"/>
                                                <ColumnDefinition Width="*"/>
                                            </Grid.ColumnDefinitions>
                                            <TextBox Grid.Column="0" x:Name="TxtNRKey" ToolTip="英文标识（不可重复），如 OUT_TIKTOK"/>
                                            <TextBlock Grid.Column="1" Text="显示名：" VerticalAlignment="Center" Margin="8,0,0,0"/>
                                            <TextBox Grid.Column="2" x:Name="TxtNRLabel"/>
                                        </Grid>

                                        <TextBlock Grid.Row="1" Grid.Column="0" Text="目标相对目录：" VerticalAlignment="Center" Margin="0,3"/>
                                        <TextBox Grid.Row="1" Grid.Column="1" x:Name="TxtNRDir" Margin="0,3"/>

                                        <TextBlock Grid.Row="2" Grid.Column="0" Text="文件名模板：" VerticalAlignment="Center" Margin="0,3"/>
                                        <TextBox Grid.Row="2" Grid.Column="1" x:Name="TxtNRTemplate" Margin="0,3"/>

                                        <TextBlock Grid.Row="3" Grid.Column="0" Text="默认内容/扩展名：" VerticalAlignment="Center" Margin="0,3"/>
                                        <Grid Grid.Row="3" Grid.Column="1" Margin="0,3">
                                            <Grid.ColumnDefinitions>
                                                <ColumnDefinition Width="*"/>
                                                <ColumnDefinition Width="75"/>
                                            </Grid.ColumnDefinitions>
                                            <TextBox Grid.Column="0" x:Name="TxtNRDefaultContent" Margin="0,0,6,0" ToolTip="内容名为空时使用的默认名称"/>
                                            <TextBox Grid.Column="1" x:Name="TxtNRDefaultExt" ToolTip="默认扩展名（如 .aep / .mp4）"/>
                                        </Grid>

                                        <TextBlock Grid.Row="4" Grid.Column="0" Text="适用界面：" VerticalAlignment="Center" Margin="0,3"/>
                                        <StackPanel Grid.Row="4" Grid.Column="1" Orientation="Horizontal" Margin="0,3">
                                            <CheckBox x:Name="ChkAppDesktop" Content="桌面归档下拉" Margin="0,0,10,0"/>
                                            <CheckBox x:Name="ChkAppAeOut" Content="AE 输出按钮" Margin="0,0,10,0"/>
                                            <CheckBox x:Name="ChkAppC4dRender" Content="C4D 渲染预设"/>
                                        </StackPanel>

                                        <TextBlock Grid.Row="5" Grid.Column="0" Text="草稿子目录：" VerticalAlignment="Center" Margin="0,3"/>
                                        <TextBox Grid.Row="5" Grid.Column="1" x:Name="TxtNRDraftDir" Margin="0,3" ToolTip="仅 AE_PROJ / CG_PROJ 存测试草稿时使用"/>

                                        <TextBlock Grid.Row="6" Grid.Column="0" Text="草稿文件名模板：" VerticalAlignment="Center" Margin="0,3"/>
                                        <TextBox Grid.Row="6" Grid.Column="1" x:Name="TxtNRDraftTemplate" Margin="0,3"/>

                                        <TextBlock Grid.Row="7" Grid.Column="0" Text="重名兜底模板：" VerticalAlignment="Center" Margin="0,3"/>
                                        <TextBox Grid.Row="7" Grid.Column="1" x:Name="TxtNRConflictTemplate" Margin="0,3" ToolTip="审片输出遇到重名文件时使用"/>

                                        <TextBlock Grid.Row="8" Grid.Column="0" Text="示例预览：" VerticalAlignment="Center" Margin="0,5" Foreground="#64748B"/>
                                        <TextBox Grid.Row="8" Grid.Column="1" x:Name="TxtNRPreview" IsReadOnly="True" Background="#EEF2FF" Foreground="#1E3A8A" FontWeight="Bold" Margin="0,5"/>
                                    </Grid>
                                </ScrollViewer>
                            </Grid>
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
$icoPath = Join-Path $Script:ToolRoot "app.ico"
if (Test-Path -LiteralPath $icoPath) {
    try { $window.Icon = [System.Windows.Media.Imaging.BitmapFrame]::Create([Uri]::new($icoPath)) } catch {}
}

# Bind controls
$ctrl = @{}
$xaml.SelectNodes("//*[@*[local-name()='Name']]") | ForEach-Object {
    $name = $_.GetAttribute("Name", "http://schemas.microsoft.com/winfx/2006/xaml")
    if ($name) { $ctrl[$name] = $window.FindName($name) }
}

$Script:EditingRules = Get-SpecRules
$Script:IsLoadingRuleEditor = $false

$Script:BuiltinPresets = @(Get-BuiltinRulePresets)
$ctrl["CmbRulePresets"].Items.Clear()
foreach ($pr in $Script:BuiltinPresets) {
    $pi = New-Object System.Windows.Controls.ComboBoxItem
    $pi.Content = [string]$pr.schemeName
    $pi.Tag = $pr
    $ctrl["CmbRulePresets"].Items.Add($pi) | Out-Null
}
if ($ctrl["CmbRulePresets"].Items.Count -gt 0) { $ctrl["CmbRulePresets"].SelectedIndex = 0 }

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

    # Refresh Tab 2 software kind filter dynamically
    $prevKind = if ($ctrl["CmbKindFilter"].SelectedItem) { [string]$ctrl["CmbKindFilter"].SelectedItem.Tag } else { "ALL" }
    $ctrl["CmbKindFilter"].Items.Clear()
    $allItem = New-Object System.Windows.Controls.ComboBoxItem
    $allItem.Content = "全部软件"
    $allItem.Tag = "ALL"
    $ctrl["CmbKindFilter"].Items.Add($allItem) | Out-Null
    $selKindIdx = 0; $kIdx = 1
    foreach ($sa in (Get-ScanAppsSpec -Rules $rules)) {
        $ki = New-Object System.Windows.Controls.ComboBoxItem
        $ki.Content = [string]$sa.label
        $ki.Tag = [string]$sa.kind
        $ctrl["CmbKindFilter"].Items.Add($ki) | Out-Null
        if ($prevKind -eq [string]$sa.kind) { $selKindIdx = $kIdx }
        $kIdx++
    }
    $ctrl["CmbKindFilter"].SelectedIndex = $selKindIdx

    # Update Tab 3 version quick buttons to reflect current format
    $fmt = $rules.formats
    $v1 = Format-SpecVersion -Major 1 -Minor 0 -Mode "major" -Formats $fmt
    $v2 = Format-SpecVersion -Major 2 -Minor 0 -Mode "major" -Formats $fmt
    $vf = if ($fmt -and $fmt.finalTag) { [string]$fmt.finalTag } else { "VF" }
    $ctrl["BtnVerV01"].Content = $v1
    $ctrl["BtnVerV02"].Content = $v2
    $ctrl["BtnVerVF"].Content = $vf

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

function Update-NamingRulePreview {
    $item = $ctrl["LstNamingRules"].SelectedItem
    if (-not $item -or -not $item.Tag) { $ctrl["TxtNRPreview"].Text = ""; return }
    $r = $item.Tag
    $fmt = $Script:EditingRules.formats
    $today = Format-SpecDate -Formats $fmt
    $v1 = Format-SpecVersion -Major 1 -Minor 0 -Mode "major" -Formats $fmt
    $seqDigits = if ($fmt -and $fmt.seqDigits) { [int]$fmt.seqDigits } else { 2 }
    $cleanSep = if ($fmt) { ($fmt.cleanEmptySeparators -ne $false) } else { $true }
    $oVal = if ($r.defaultContent) { [string]$r.defaultContent } else { "模块" }
    $vars = @{ P = "久设宣传片"; O = $oVal; V = $v1; D = $today; A = "张三"; R = "1080p"; SEQ = ((1).ToString("D$seqDigits")) }
    $d = Expand-SpecTemplate -Template ([string]$r.dir) -Vars $vars -CleanEmptySeparators $cleanSep
    $f = (Expand-SpecTemplate -Template ([string]$r.template) -Vars $vars -CleanEmptySeparators $cleanSep) + ([string]$r.defaultExt)
    $ctrl["TxtNRPreview"].Text = (Join-Path $d $f)
}

function Load-SelectedNamingRuleToFields {
    $item = $ctrl["LstNamingRules"].SelectedItem
    if (-not $item -or -not $item.Tag) { return }
    $r = $item.Tag
    $Script:IsLoadingRuleEditor = $true
    try {
        $ctrl["TxtNRKey"].Text = [string]$r.key
        $ctrl["TxtNRLabel"].Text = [string]$r.label
        $ctrl["TxtNRDir"].Text = [string]$r.dir
        $ctrl["TxtNRTemplate"].Text = [string]$r.template
        $ctrl["TxtNRDefaultContent"].Text = [string]$r.defaultContent
        $ctrl["TxtNRDefaultExt"].Text = [string]$r.defaultExt
        $ctrl["TxtNRDraftDir"].Text = if ($r.draftDir) { [string]$r.draftDir } else { "" }
        $ctrl["TxtNRDraftTemplate"].Text = if ($r.draftTemplate) { [string]$r.draftTemplate } else { "" }
        $ctrl["TxtNRConflictTemplate"].Text = if ($r.conflictTemplate) { [string]$r.conflictTemplate } else { "" }
        $apps = if ($r.targetApps) { @($r.targetApps) } else { @() }
        $ctrl["ChkAppDesktop"].IsChecked = ($apps -contains "desktop") -or ($apps.Count -eq 0 -and $r.showInDesktop -ne $false)
        $ctrl["ChkAppAeOut"].IsChecked = ($apps -contains "ae_output")
        $ctrl["ChkAppC4dRender"].IsChecked = ($apps -contains "c4d_render")
        Update-NamingRulePreview
    } finally {
        $Script:IsLoadingRuleEditor = $false
    }
}

function Rebuild-NamingRulesList {
    param([int]$SelectIndex = 0)
    $ctrl["LstNamingRules"].Items.Clear()
    foreach ($nr in @($Script:EditingRules.namingRules)) {
        $li = New-Object System.Windows.Controls.ListBoxItem
        $li.Content = "[$($nr.key)] $($nr.label)  →  $($nr.template)$($nr.defaultExt)"
        $li.Tag = $nr
        $ctrl["LstNamingRules"].Items.Add($li) | Out-Null
    }
    $cnt = $ctrl["LstNamingRules"].Items.Count
    if ($cnt -gt 0) {
        if ($SelectIndex -lt 0) { $SelectIndex = 0 }
        if ($SelectIndex -ge $cnt) { $SelectIndex = $cnt - 1 }
        $ctrl["LstNamingRules"].SelectedIndex = $SelectIndex
        Load-SelectedNamingRuleToFields
    }
}

function Load-RuleManagerUI {
    param($RulesOverride = $null)
    $Script:EditingRules = if ($RulesOverride) { $RulesOverride } else { Get-SpecRules }
    $r = $Script:EditingRules
    $Script:IsLoadingRuleEditor = $true
    try {
        $ctrl["TxtRuleSchemeName"].Text = [string]$r.schemeName
        $ctrl["TxtRuleIdPrefix"].Text = [string]$r.project.idPrefix
        $ctrl["TxtRuleIdDigits"].Text = [string]$r.project.idDigits
        $ctrl["TxtRuleFolderTpl"].Text = [string]$r.project.folderTemplate
        $ctrl["CmbFmtDate"].Text = if ($r.formats.dateFormat) { [string]$r.formats.dateFormat } else { "yyyyMMdd" }
        $ctrl["TxtFmtSeqDigits"].Text = if ($r.formats.seqDigits) { [string]$r.formats.seqDigits } else { "2" }
        $ctrl["TxtFmtVerPrefix"].Text = if ($r.formats.versionPrefix) { [string]$r.formats.versionPrefix } else { "V" }
        $ctrl["TxtFmtVerDigits"].Text = if ($r.formats.versionDigits) { [string]$r.formats.versionDigits } else { "2" }
        $ctrl["TxtFmtMinorSep"].Text = if ($r.formats.minorSeparator) { [string]$r.formats.minorSeparator } else { "_" }
        $ctrl["TxtFmtFinalTag"].Text = if ($r.formats.finalTag) { [string]$r.formats.finalTag } else { "VF" }
        $ctrl["ChkFmtCleanSep"].IsChecked = ($r.formats.cleanEmptySeparators -ne $false)
        $pm = if ($r.formats.prefixMode) { [string]$r.formats.prefixMode } else { "smart_cn" }
        for ($i = 0; $i -lt $ctrl["CmbFmtPrefixMode"].Items.Count; $i++) {
            if ($ctrl["CmbFmtPrefixMode"].Items[$i].Tag -eq $pm) { $ctrl["CmbFmtPrefixMode"].SelectedIndex = $i; break }
        }
        $ctrl["TxtRuleDraftFolder"].Text = [string]$r.scanRoots.draftFolderName
        $saLines = @((Get-ScanAppsSpec -Rules $r) | ForEach-Object { "$($_.kind)|$($_.label)|$($_.dir)|$($_.ext)" })
        $ctrl["TxtRuleScanApps"].Text = ($saLines -join "`r`n")
        $ctrl["TxtRuleFolders"].Text = (@($r.folders) -join "`r`n")
        Rebuild-NamingRulesList -SelectIndex 0
    } finally {
        $Script:IsLoadingRuleEditor = $false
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
    if ($cl -or $pn) {
        $dirName = Expand-SpecTemplate -Template $fTpl -Vars @{ ID = $id; DATE = $dt; CLIENT = $cl; PROJECT = $pn }
        $aeEx = Build-StandardTarget -ProjectPath "X:" -RuleKey "AE_PROJ" -FilePrefix $pre -ContentName "片头" -VersionTag "V01" -Author "署名" -Resolution "1080p" -OrigExt "" -Rules $rules
        $ctrl["TxtPreviewProjPath"].Text = (Join-Path $cfg.projectsRoot $dirName) + "  （文件将如：$($aeEx.FileName)）"
    } else {
        $dirName = Expand-SpecTemplate -Template $fTpl -Vars @{ ID = $id; DATE = $dt; CLIENT = "客户名称"; PROJECT = "项目类型" }
        $ctrl["TxtPreviewProjPath"].Text = Join-Path $cfg.projectsRoot $dirName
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
        $newPath = New-StandardProject `
            -ProjectsRoot $cfg.projectsRoot `
            -ProjectId $ctrl["TxtProjId"].Text.Trim() `
            -StartDate $ctrl["TxtStartDate"].Text.Trim() `
            -ClientName $ctrl["TxtClientName"].Text.Trim() `
            -ProjectName $ctrl["CmbProjectType"].Text.Trim() `
            -FilePrefix $ctrl["TxtFilePrefix"].Text.Trim() `
            -Author $ctrl["TxtCreateAuthor"].Text.Trim()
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
    $ctrl["TxtStatus"].Text = "已刷新本机 AE / C4D 插件状态。"
})

$ctrl["BtnInstallPlugins"].Add_Click({
    Save-ToolRootMarker -ToolRoot $Script:ToolRoot
    $aeTargets = Find-AfterEffectsTargets -ToolRoot $Script:ToolRoot
    $c4dTargets = Find-Cinema4DTargets -ToolRoot $Script:ToolRoot
    $needAdmin = (@($aeTargets) + @($c4dTargets) | Where-Object { $_.NeedsAdmin }).Count -gt 0
    if ($needAdmin -and -not (Test-IsAdministrator)) {
        $installer = Join-Path $Script:ToolRoot "install.ps1"
        if (Test-Path -LiteralPath $installer) {
            try {
                $argList = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$installer`"", "-NoPause", "-SkipShortcut", "-NoElevate", "-ToolRoot", "`"$($Script:ToolRoot)`"")
                $proc = Start-Process -FilePath "powershell.exe" -ArgumentList $argList -Verb RunAs -Wait -PassThru
                Update-PluginStatus
                if ($proc.ExitCode -eq 0) {
                    $ctrl["TxtStatus"].Text = "已完成 AE / C4D 插件一键安装与更新。"
                    [System.Windows.MessageBox]::Show("已完成 AE & C4D 插件安装/更新！", "完成", "OK", "Information")
                } else {
                    $ctrl["TxtStatus"].Text = "插件安装进程返回代码：$($proc.ExitCode)"
                }
                return
            } catch {
                [System.Windows.MessageBox]::Show("已取消管理员授权，将继续安装无需管理员权限的插件。", "提示", "OK", "Warning")
            }
        }
    }
    $report = Install-ProjectSpecPlugins -ToolRoot $Script:ToolRoot -AeTargets $aeTargets -C4dTargets $c4dTargets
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

# Tab 5: Rule Manager events
$ctrl["LstNamingRules"].Add_SelectionChanged({ Load-SelectedNamingRuleToFields })

$syncRuleField = {
    if ($Script:IsLoadingRuleEditor) { return }
    $item = $ctrl["LstNamingRules"].SelectedItem
    if (-not $item -or -not $item.Tag) { return }
    $nr = $item.Tag
    $newKey = ($ctrl["TxtNRKey"].Text.Trim() -replace '[^A-Za-z0-9_]', '_')
    if ($newKey) { $nr.key = $newKey }
    $nr.label = $ctrl["TxtNRLabel"].Text.Trim()
    $nr.dir = $ctrl["TxtNRDir"].Text.Trim()
    $nr.template = $ctrl["TxtNRTemplate"].Text.Trim()
    $nr.defaultContent = $ctrl["TxtNRDefaultContent"].Text.Trim()
    $nr.defaultExt = $ctrl["TxtNRDefaultExt"].Text.Trim()
    $apps = @()
    if ($ctrl["ChkAppDesktop"].IsChecked) { $apps += "desktop" }
    if ($ctrl["ChkAppAeOut"].IsChecked) { $apps += "ae_output" }
    if ($ctrl["ChkAppC4dRender"].IsChecked) { $apps += "c4d_render" }
    if ($nr.key -eq "AE_PROJ" -and ($apps -notcontains "ae_save")) { $apps += "ae_save" }
    if ($nr.key -eq "CG_PROJ" -and ($apps -notcontains "c4d_save")) { $apps += "c4d_save" }
    $nr | Add-Member -NotePropertyName targetApps -NotePropertyValue $apps -Force
    $nr | Add-Member -NotePropertyName showInDesktop -NotePropertyValue ([bool]$ctrl["ChkAppDesktop"].IsChecked) -Force
    $dd = $ctrl["TxtNRDraftDir"].Text.Trim()
    $dt = $ctrl["TxtNRDraftTemplate"].Text.Trim()
    $ct = $ctrl["TxtNRConflictTemplate"].Text.Trim()
    if ($dd) { $nr | Add-Member -NotePropertyName draftDir -NotePropertyValue $dd -Force }
    if ($dt) { $nr | Add-Member -NotePropertyName draftTemplate -NotePropertyValue $dt -Force }
    if ($ct) { $nr | Add-Member -NotePropertyName conflictTemplate -NotePropertyValue $ct -Force }
    $item.Content = "[$($nr.key)] $($nr.label)  →  $($nr.template)$($nr.defaultExt)"
    Update-NamingRulePreview
}

foreach ($fn in @("TxtNRKey", "TxtNRLabel", "TxtNRDir", "TxtNRTemplate", "TxtNRDefaultContent", "TxtNRDefaultExt", "TxtNRDraftDir", "TxtNRDraftTemplate", "TxtNRConflictTemplate")) {
    $ctrl[$fn].Add_TextChanged($syncRuleField)
}
foreach ($cn in @("ChkAppDesktop", "ChkAppAeOut", "ChkAppC4dRender")) {
    $ctrl[$cn].Add_Click($syncRuleField)
}

$tokenMap = @{
    BtnTokP = "{P}"; BtnTokO = "{O}"; BtnTokV = "{V}"; BtnTokD = "{D}";
    BtnTokA = "{A}"; BtnTokR = "{R}"; BtnTokSEQ = "{SEQ}"
}
foreach ($tk in $tokenMap.Keys) {
    $tokVal = $tokenMap[$tk]
    $ctrl[$tk].Add_Click({
        $tb = $ctrl["TxtNRTemplate"]
        $pos = $tb.CaretIndex
        $t = $tb.Text
        $ins = if ($t -and $pos -gt 0 -and $t[$pos - 1] -ne "_" -and $t[$pos - 1] -ne "-") { "_$tokVal" } else { $tokVal }
        $tb.Text = $t.Insert($pos, $ins)
        $tb.CaretIndex = $pos + $ins.Length
        $tb.Focus() | Out-Null
    }.GetNewClosure())
}

$ctrl["BtnAddRule"].Add_Click({
    $n = @($Script:EditingRules.namingRules).Count + 1
    $newRule = [PSCustomObject]@{
        key = "CUSTOM_$n"
        label = "自定义规则 $n"
        dir = "06_EXPORT输出成片\01_DRAFT草稿版"
        template = "{P}_{O}_{V}_{D}"
        defaultContent = "成片"
        defaultExt = ".mp4"
        showInDesktop = $true
        targetApps = @("desktop", "ae_output")
    }
    $Script:EditingRules.namingRules = @($Script:EditingRules.namingRules) + @($newRule)
    Rebuild-NamingRulesList -SelectIndex (@($Script:EditingRules.namingRules).Count - 1)
})

$ctrl["BtnDupRule"].Add_Click({
    $idx = $ctrl["LstNamingRules"].SelectedIndex
    if ($idx -lt 0) { return }
    $src = $Script:EditingRules.namingRules[$idx]
    $clone = ($src | ConvertTo-Json -Depth 5 | ConvertFrom-Json)
    $clone.key = "$($src.key)_COPY"
    $clone.label = "$($src.label) (副本)"
    $Script:EditingRules.namingRules = @($Script:EditingRules.namingRules) + @($clone)
    Rebuild-NamingRulesList -SelectIndex (@($Script:EditingRules.namingRules).Count - 1)
})

$ctrl["BtnDelRule"].Add_Click({
    $idx = $ctrl["LstNamingRules"].SelectedIndex
    if ($idx -lt 0 -or @($Script:EditingRules.namingRules).Count -le 1) { return }
    $arr = New-Object System.Collections.ArrayList
    for ($i = 0; $i -lt @($Script:EditingRules.namingRules).Count; $i++) {
        if ($i -ne $idx) { [void]$arr.Add($Script:EditingRules.namingRules[$i]) }
    }
    $Script:EditingRules.namingRules = @($arr.ToArray())
    Rebuild-NamingRulesList -SelectIndex $idx
})

$ctrl["BtnMoveRuleUp"].Add_Click({
    $idx = $ctrl["LstNamingRules"].SelectedIndex
    if ($idx -le 0) { return }
    $arr = @($Script:EditingRules.namingRules)
    $tmp = $arr[$idx - 1]; $arr[$idx - 1] = $arr[$idx]; $arr[$idx] = $tmp
    $Script:EditingRules.namingRules = $arr
    Rebuild-NamingRulesList -SelectIndex ($idx - 1)
})

$ctrl["BtnMoveRuleDown"].Add_Click({
    $idx = $ctrl["LstNamingRules"].SelectedIndex
    $arr = @($Script:EditingRules.namingRules)
    if ($idx -lt 0 -or $idx -ge ($arr.Count - 1)) { return }
    $tmp = $arr[$idx + 1]; $arr[$idx + 1] = $arr[$idx]; $arr[$idx] = $tmp
    $Script:EditingRules.namingRules = $arr
    Rebuild-NamingRulesList -SelectIndex ($idx + 1)
})

$ctrl["BtnLoadPreset"].Add_Click({
    $sel = $ctrl["CmbRulePresets"].SelectedItem
    if (-not $sel -or -not $sel.Tag) { return }
    $ans = [System.Windows.MessageBox]::Show("将【$($sel.Content)】加载到编辑区？（加载后点击「保存规范到 rules.json」才会正式生效）", "加载行业预设", "YesNo", "Question")
    if ($ans -eq "Yes") {
        $copy = ($sel.Tag | ConvertTo-Json -Depth 8 | ConvertFrom-Json)
        Load-RuleManagerUI -RulesOverride $copy
        $ctrl["TxtStatus"].Text = "已加载预设【$($sel.Content)】，确认后请点「保存规范到 rules.json」。"
    }
})

$ctrl["BtnSaveRules"].Add_Click({
    try {
        $r = $Script:EditingRules
        $r.schemeName = $ctrl["TxtRuleSchemeName"].Text.Trim()
        $r.project.idPrefix = if ($ctrl["TxtRuleIdPrefix"].Text.Trim()) { $ctrl["TxtRuleIdPrefix"].Text.Trim() } else { "P" }
        $digits = 3
        if ([int]::TryParse($ctrl["TxtRuleIdDigits"].Text.Trim(), [ref]$digits) -and $digits -ge 1 -and $digits -le 6) { $r.project.idDigits = $digits }
        $r.project.folderTemplate = if ($ctrl["TxtRuleFolderTpl"].Text.Trim()) { $ctrl["TxtRuleFolderTpl"].Text.Trim() } else { "{ID}_{DATE}_{CLIENT}_{PROJECT}" }

        $r.formats.dateFormat = if ($ctrl["CmbFmtDate"].Text.Trim()) { $ctrl["CmbFmtDate"].Text.Trim() } else { "yyyyMMdd" }
        $sd = 2; if ([int]::TryParse($ctrl["TxtFmtSeqDigits"].Text.Trim(), [ref]$sd) -and $sd -ge 1 -and $sd -le 4) { $r.formats.seqDigits = $sd }
        $r.formats.versionPrefix = if ($ctrl["TxtFmtVerPrefix"].Text.Trim()) { $ctrl["TxtFmtVerPrefix"].Text.Trim() } else { "V" }
        $vd = 2; if ([int]::TryParse($ctrl["TxtFmtVerDigits"].Text.Trim(), [ref]$vd) -and $vd -ge 1 -and $vd -le 4) { $r.formats.versionDigits = $vd }
        $r.formats.minorSeparator = if ($ctrl["TxtFmtMinorSep"].Text.Trim()) { $ctrl["TxtFmtMinorSep"].Text.Trim() } else { "_" }
        $r.formats.finalTag = if ($ctrl["TxtFmtFinalTag"].Text.Trim()) { $ctrl["TxtFmtFinalTag"].Text.Trim() } else { "VF" }
        $r.formats.cleanEmptySeparators = [bool]$ctrl["ChkFmtCleanSep"].IsChecked
        if ($ctrl["CmbFmtPrefixMode"].SelectedItem -and $ctrl["CmbFmtPrefixMode"].SelectedItem.Tag) {
            $r.formats.prefixMode = [string]$ctrl["CmbFmtPrefixMode"].SelectedItem.Tag
        }

        $r.scanRoots.draftFolderName = $ctrl["TxtRuleDraftFolder"].Text.Trim()
        $scanAppsArr = @()
        foreach ($ln in ($ctrl["TxtRuleScanApps"].Text -split "`r?`n")) {
            $t = $ln.Trim()
            if (-not $t) { continue }
            $parts = $t -split '\|'
            if ($parts.Count -ge 4) {
                $scanAppsArr += [PSCustomObject]@{ kind = $parts[0].Trim(); label = $parts[1].Trim(); dir = $parts[2].Trim(); ext = $parts[3].Trim() }
            }
        }
        if ($scanAppsArr.Count -gt 0) { $r.scanApps = $scanAppsArr }

        $foldersArr = @($ctrl["TxtRuleFolders"].Text -split "`r?`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne "" })
        if ($foldersArr.Count -eq 0) { throw "项目子目录树不能为空。" }
        $r.folders = $foldersArr
        Save-SpecRules -RulesObj $r -ToolRoot $Script:ToolRoot
        Refresh-RulesBindings
        Refresh-AllUI
        $ctrl["TxtStatus"].Text = "已保存规范方案到 rules.json，AE / C4D 与桌面端已同步生效。"
        [System.Windows.MessageBox]::Show("规范模板已保存到 rules.json！`n桌面端、AE 与 C4D 插件已立即生效。", "保存成功", "OK", "Information")
    } catch {
        [System.Windows.MessageBox]::Show($_.Exception.Message, "保存失败", "OK", "Warning")
    }
})

$ctrl["BtnImportRules"].Add_Click({
    $ofd = New-Object System.Windows.Forms.OpenFileDialog
    $ofd.Filter = "JSON 规范文件 (*.json)|*.json"
    $ofd.Title = "导入团队规范模板 (rules.json)"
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
        $json = (Merge-SpecRulesWithDefaults -Loaded $Script:EditingRules) | ConvertTo-Json -Depth 8
        Write-Utf8NoBom -Path $sfd.FileName -Text $json
        $ctrl["TxtStatus"].Text = "已导出规范方案到：$($sfd.FileName)"
    }
})

$ctrl["BtnResetRules"].Add_Click({
    $ans = [System.Windows.MessageBox]::Show("确定要将目录树与命名规则恢复为出厂默认规范吗？", "恢复默认规范", "YesNo", "Question")
    if ($ans -eq "Yes") {
        Reset-SpecRules -ToolRoot $Script:ToolRoot | Out-Null
        Load-RuleManagerUI
        Refresh-RulesBindings
        Refresh-AllUI
        $ctrl["TxtStatus"].Text = "已恢复默认规范模板。"
    }
})

Refresh-AllUI
if ($StartTab -ge 0 -and $StartTab -lt $ctrl["MainTabs"].Items.Count) {
    $ctrl["MainTabs"].SelectedIndex = $StartTab
}
$window.ShowDialog() | Out-Null
