#!/usr/bin/env python3
# Writes ios/BorderlessPulse.xcodeproj from the Swift files in ios/BorderlessPulse, so the project
# is committed and opens in Xcode as is. Run it after adding, removing or renaming a Swift file:
#   python3 ios/scripts/gen-xcodeproj.py
# CI runs it and fails if the committed project differs.
import hashlib, os, sys
root = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
root = os.path.normpath(root)
def I(s): return hashlib.md5(s.encode()).hexdigest()[:24].upper()
src = sorted(os.path.relpath(os.path.join(d, f), os.path.join(root, 'BorderlessPulse'))
             for d, _, fs in os.walk(os.path.join(root, 'BorderlessPulse')) for f in fs if f.endswith('.swift'))
PROJ, TGT, MAIN, GRP, PRODS, APP = I('proj'), I('target'), I('maingroup'), I('group:BorderlessPulse'), I('products'), I('app')
SRCPH, RESPH, FWPH = I('ph:sources'), I('ph:resources'), I('ph:frameworks')
ASSETS, ASSETS_B = I('file:Assets'), I('build:Assets')
PCL, TCL = I('cl:proj'), I('cl:target')
PD, PR, TD, TR = I('cfg:pd'), I('cfg:pr'), I('cfg:td'), I('cfg:tr')
VIEWS = I('group:Views')
L = []
w = L.append
w('// !$*UTF8*$!\n{\n\tarchiveVersion = 1;\n\tclasses = {\n\t};\n\tobjectVersion = 56;\n\tobjects = {\n')
w('\n/* Begin PBXBuildFile section */\n')
for f in src:
    w(f'\t\t{I("build:"+f)} /* {os.path.basename(f)} in Sources */ = {{isa = PBXBuildFile; fileRef = {I("file:"+f)} /* {os.path.basename(f)} */; }};\n')
w(f'\t\t{ASSETS_B} /* Assets.xcassets in Resources */ = {{isa = PBXBuildFile; fileRef = {ASSETS} /* Assets.xcassets */; }};\n')
w('/* End PBXBuildFile section */\n\n/* Begin PBXFileReference section */\n')
w(f'\t\t{APP} /* BorderlessPulse.app */ = {{isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = BorderlessPulse.app; sourceTree = BUILT_PRODUCTS_DIR; }};\n')
w(f'\t\t{ASSETS} /* Assets.xcassets */ = {{isa = PBXFileReference; lastKnownFileType = folder.assetcatalog; path = Assets.xcassets; sourceTree = "<group>"; }};\n')
for f in src:
    b = os.path.basename(f)
    w(f'\t\t{I("file:"+f)} /* {b} */ = {{isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = {b}; sourceTree = "<group>"; }};\n')
w('/* End PBXFileReference section */\n\n/* Begin PBXFrameworksBuildPhase section */\n')
w(f'\t\t{FWPH} /* Frameworks */ = {{\n\t\t\tisa = PBXFrameworksBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t}};\n')
w('/* End PBXFrameworksBuildPhase section */\n\n/* Begin PBXGroup section */\n')
def group(id, name, children, path=None):
    w(f'\t\t{id} /* {name} */ = {{\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = (\n')
    for cid, cn in children: w(f'\t\t\t\t{cid} /* {cn} */,\n')
    w('\t\t\t);\n' + (f'\t\t\tpath = {path};\n' if path else (f'\t\t\tname = {name};\n' if name != '' else '')) + '\t\t\tsourceTree = "<group>";\n\t\t};\n')
top = [f for f in src if '/' not in f]; views = [f for f in src if f.startswith('Views/')]
assert len(top) + len(views) == len(src)
group(MAIN, '', [(GRP, 'BorderlessPulse'), (PRODS, 'Products')])
group(GRP, 'BorderlessPulse', [(I('file:'+f), f) for f in top] + [(VIEWS, 'Views'), (ASSETS, 'Assets.xcassets')], path='BorderlessPulse')
group(PRODS, 'Products', [(APP, 'BorderlessPulse.app')])
group(VIEWS, 'Views', [(I('file:'+f), os.path.basename(f)) for f in views], path='Views')
w('/* End PBXGroup section */\n\n/* Begin PBXNativeTarget section */\n')
w(f'''\t\t{TGT} /* BorderlessPulse */ = {{
\t\t\tisa = PBXNativeTarget;
\t\t\tbuildConfigurationList = {TCL} /* Build configuration list for PBXNativeTarget "BorderlessPulse" */;
\t\t\tbuildPhases = (
\t\t\t\t{SRCPH} /* Sources */,
\t\t\t\t{FWPH} /* Frameworks */,
\t\t\t\t{RESPH} /* Resources */,
\t\t\t);
\t\t\tbuildRules = (
\t\t\t);
\t\t\tdependencies = (
\t\t\t);
\t\t\tname = BorderlessPulse;
\t\t\tproductName = BorderlessPulse;
\t\t\tproductReference = {APP} /* BorderlessPulse.app */;
\t\t\tproductType = "com.apple.product-type.application";
\t\t}};
/* End PBXNativeTarget section */

/* Begin PBXProject section */
\t\t{PROJ} /* Project object */ = {{
\t\t\tisa = PBXProject;
\t\t\tattributes = {{
\t\t\t\tBuildIndependentTargetsInParallel = 1;
\t\t\t\tLastSwiftUpdateCheck = 1600;
\t\t\t\tLastUpgradeCheck = 1600;
\t\t\t\tTargetAttributes = {{
\t\t\t\t\t{TGT} = {{
\t\t\t\t\t\tCreatedOnToolsVersion = 16.0;
\t\t\t\t\t}};
\t\t\t\t}};
\t\t\t}};
\t\t\tbuildConfigurationList = {PCL} /* Build configuration list for PBXProject "BorderlessPulse" */;
\t\t\tcompatibilityVersion = "Xcode 14.0";
\t\t\tdevelopmentRegion = en;
\t\t\thasScannedForEncodings = 0;
\t\t\tknownRegions = (
\t\t\t\ten,
\t\t\t\tBase,
\t\t\t);
\t\t\tmainGroup = {MAIN};
\t\t\tproductRefGroup = {PRODS} /* Products */;
\t\t\tprojectDirPath = "";
\t\t\tprojectRoot = "";
\t\t\ttargets = (
\t\t\t\t{TGT} /* BorderlessPulse */,
\t\t\t);
\t\t}};
/* End PBXProject section */

/* Begin PBXResourcesBuildPhase section */
\t\t{RESPH} /* Resources */ = {{
\t\t\tisa = PBXResourcesBuildPhase;
\t\t\tbuildActionMask = 2147483647;
\t\t\tfiles = (
\t\t\t\t{ASSETS_B} /* Assets.xcassets in Resources */,
\t\t\t);
\t\t\trunOnlyForDeploymentPostprocessing = 0;
\t\t}};
/* End PBXResourcesBuildPhase section */

/* Begin PBXSourcesBuildPhase section */
\t\t{SRCPH} /* Sources */ = {{
\t\t\tisa = PBXSourcesBuildPhase;
\t\t\tbuildActionMask = 2147483647;
\t\t\tfiles = (
''')
for f in src: w(f'\t\t\t\t{I("build:"+f)} /* {os.path.basename(f)} in Sources */,\n')
w('\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t};\n/* End PBXSourcesBuildPhase section */\n\n/* Begin XCBuildConfiguration section */\n')
common = {
 'ALWAYS_SEARCH_USER_PATHS': 'NO', 'CLANG_ENABLE_MODULES': 'YES', 'CLANG_ENABLE_OBJC_ARC': 'YES',
 'COPY_PHASE_STRIP': 'NO', 'CURRENT_PROJECT_VERSION': '1', 'ENABLE_STRICT_OBJC_MSGSEND': 'YES',
 'GCC_NO_COMMON_BLOCKS': 'YES', 'IPHONEOS_DEPLOYMENT_TARGET': '17.0', 'MARKETING_VERSION': '0.1.0',
 'SDKROOT': 'iphoneos', 'SWIFT_VERSION': '5.0',
}
dbg = {**common, 'DEBUG_INFORMATION_FORMAT': 'dwarf', 'ENABLE_TESTABILITY': 'YES', 'GCC_OPTIMIZATION_LEVEL': '0',
       'GCC_PREPROCESSOR_DEFINITIONS': '(\n\t\t\t\t\t"DEBUG=1",\n\t\t\t\t\t"$(inherited)",\n\t\t\t\t)', 'ONLY_ACTIVE_ARCH': 'YES',
       'SWIFT_ACTIVE_COMPILATION_CONDITIONS': 'DEBUG', 'SWIFT_OPTIMIZATION_LEVEL': '"-Onone"'}
rel = {**common, 'DEBUG_INFORMATION_FORMAT': '"dwarf-with-dsym"', 'ENABLE_NS_ASSERTIONS': 'NO', 'SWIFT_COMPILATION_MODE': 'wholemodule',
       'SWIFT_OPTIMIZATION_LEVEL': '"-O"', 'VALIDATE_PRODUCT': 'YES'}
tgt = {
 'ASSETCATALOG_COMPILER_APPICON_NAME': 'AppIcon', 'CODE_SIGN_STYLE': 'Automatic', 'DEVELOPMENT_TEAM': '""',
 'GENERATE_INFOPLIST_FILE': 'YES', 'INFOPLIST_KEY_CFBundleDisplayName': 'Pulse',
 'INFOPLIST_KEY_UILaunchScreen_Generation': 'YES', 'INFOPLIST_KEY_UIStatusBarStyle': 'UIStatusBarStyleLightContent',
 'INFOPLIST_KEY_UISupportedInterfaceOrientations_iPhone': 'UIInterfaceOrientationPortrait',
 'INFOPLIST_KEY_UISupportedInterfaceOrientations_iPad': '"UIInterfaceOrientationPortrait UIInterfaceOrientationPortraitUpsideDown UIInterfaceOrientationLandscapeLeft UIInterfaceOrientationLandscapeRight"',
 'LD_RUNPATH_SEARCH_PATHS': '(\n\t\t\t\t\t"$(inherited)",\n\t\t\t\t\t"@executable_path/Frameworks",\n\t\t\t\t)',
 'PRODUCT_BUNDLE_IDENTIFIER': 'dev.cyclebyte.borderless.pulse', 'PRODUCT_NAME': '"$(TARGET_NAME)"',
 'SWIFT_EMIT_LOC_STRINGS': 'YES', 'TARGETED_DEVICE_FAMILY': '"1,2"',
}
def cfg(id, name, s):
    w(f'\t\t{id} /* {name} */ = {{\n\t\t\tisa = XCBuildConfiguration;\n\t\t\tbuildSettings = {{\n')
    for k in sorted(s): w(f'\t\t\t\t{k} = {s[k]};\n')
    w(f'\t\t\t}};\n\t\t\tname = {name};\n\t\t}};\n')
cfg(PD, 'Debug', dbg); cfg(PR, 'Release', rel); cfg(TD, 'Debug', tgt); cfg(TR, 'Release', tgt)
w('/* End XCBuildConfiguration section */\n\n/* Begin XCConfigurationList section */\n')
for id, what, d, r in [(PCL, 'PBXProject', PD, PR), (TCL, 'PBXNativeTarget', TD, TR)]:
    w(f'\t\t{id} /* Build configuration list for {what} "BorderlessPulse" */ = {{\n\t\t\tisa = XCConfigurationList;\n\t\t\tbuildConfigurations = (\n\t\t\t\t{d} /* Debug */,\n\t\t\t\t{r} /* Release */,\n\t\t\t);\n\t\t\tdefaultConfigurationIsVisible = 0;\n\t\t\tdefaultConfigurationName = Release;\n\t\t}};\n')
w('/* End XCConfigurationList section */\n\t};\n\trootObject = ' + PROJ + ' /* Project object */;\n}\n')
out = os.path.join(root, 'BorderlessPulse.xcodeproj')
os.makedirs(os.path.join(out, 'xcshareddata', 'xcschemes'), exist_ok=True)
os.makedirs(os.path.join(out, 'project.xcworkspace'), exist_ok=True)
open(os.path.join(out, 'project.pbxproj'), 'w').write(''.join(L))
open(os.path.join(out, 'project.xcworkspace', 'contents.xcworkspacedata'), 'w').write('<?xml version="1.0" encoding="UTF-8"?>\n<Workspace\n   version = "1.0">\n   <FileRef\n      location = "self:">\n   </FileRef>\n</Workspace>\n')
ref = f'''<BuildableReference
               BuildableIdentifier = "primary"
               BlueprintIdentifier = "{TGT}"
               BuildableName = "BorderlessPulse.app"
               BlueprintName = "BorderlessPulse"
               ReferencedContainer = "container:BorderlessPulse.xcodeproj">
            </BuildableReference>'''
open(os.path.join(out, 'xcshareddata', 'xcschemes', 'BorderlessPulse.xcscheme'), 'w').write(f'''<?xml version="1.0" encoding="UTF-8"?>
<Scheme
   LastUpgradeVersion = "1600"
   version = "1.7">
   <BuildAction
      parallelizeBuildables = "YES"
      buildImplicitDependencies = "YES">
      <BuildActionEntries>
         <BuildActionEntry
            buildForTesting = "YES"
            buildForRunning = "YES"
            buildForProfiling = "YES"
            buildForArchiving = "YES"
            buildForAnalyzing = "YES">
            {ref}
         </BuildActionEntry>
      </BuildActionEntries>
   </BuildAction>
   <TestAction
      buildConfiguration = "Debug"
      selectedDebuggerIdentifier = "Xcode.DebuggerFoundation.Debugger.LLDB"
      selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB"
      shouldUseLaunchSchemeArgsEnv = "YES">
   </TestAction>
   <LaunchAction
      buildConfiguration = "Debug"
      selectedDebuggerIdentifier = "Xcode.DebuggerFoundation.Debugger.LLDB"
      selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB"
      launchStyle = "0"
      useCustomWorkingDirectory = "NO"
      ignoresPersistentStateOnLaunch = "NO"
      debugDocumentVersioning = "YES"
      debugServiceExtension = "internal"
      allowLocationSimulation = "YES">
      <BuildableProductRunnable
         runnableDebuggingMode = "0">
         {ref}
      </BuildableProductRunnable>
   </LaunchAction>
   <ProfileAction
      buildConfiguration = "Release"
      shouldUseLaunchSchemeArgsEnv = "YES"
      savedToolIdentifier = ""
      useCustomWorkingDirectory = "NO"
      debugDocumentVersioning = "YES">
      <BuildableProductRunnable
         runnableDebuggingMode = "0">
         {ref}
      </BuildableProductRunnable>
   </ProfileAction>
   <AnalyzeAction
      buildConfiguration = "Debug">
   </AnalyzeAction>
   <ArchiveAction
      buildConfiguration = "Release"
      revealArchiveInOrganizer = "YES">
   </ArchiveAction>
</Scheme>
''')
print(len(src), 'swift files')
