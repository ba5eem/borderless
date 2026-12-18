#!/usr/bin/env python3
# Writes ios/BorderlessPulse.xcodeproj from the Swift files in ios/BorderlessPulse (the app) and
# ios/BorderlessPulseTests (its unit tests) and ios/BorderlessPulseUITests (its UI tests), so the project is committed and opens in Xcode as is.
# Run it after adding, removing or renaming a Swift file or a test fixture:
#   python3 ios/scripts/gen-xcodeproj.py
# CI runs it and fails if the committed project differs.
import hashlib, os, sys
root = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
root = os.path.normpath(root)
def I(s): return hashlib.md5(s.encode()).hexdigest()[:24].upper()
src = sorted(os.path.relpath(os.path.join(d, f), os.path.join(root, 'BorderlessPulse'))
             for d, _, fs in os.walk(os.path.join(root, 'BorderlessPulse')) for f in fs if f.endswith('.swift'))
tests = sorted(f for f in os.listdir(os.path.join(root, 'BorderlessPulseTests')) if f.endswith('.swift'))
TTGT, TGRP, XCT = I('target:tests'), I('group:BorderlessPulseTests'), I('xctest')
TSRCPH, TFWPH, TCL2, TTD, TTR = I('ph:tests:sources'), I('ph:tests:frameworks'), I('cl:tests'), I('cfg:ttd'), I('cfg:ttr')
TDEP, TPROXY = I('dep:tests'), I('proxy:tests')
# The tests' fixtures are copied into the test bundle, so the Simulator reads them from there and not from the Mac's source tree.
fixtures = sorted(os.listdir(os.path.join(root, 'BorderlessPulseTests', 'Fixtures')))
TRESPH, FIXGRP = I('ph:tests:resources'), I('group:Fixtures')
# The UI tests drive the app in its own process (XCUITest), so they are a separate target with no TEST_HOST.
uitests = sorted(f for f in os.listdir(os.path.join(root, 'BorderlessPulseUITests')) if f.endswith('.swift'))
UTGT, UGRP, UXCT = I('target:uitests'), I('group:BorderlessPulseUITests'), I('uixctest')
USRCPH, UFWPH, UCL, UTD, UTR = I('ph:uitests:sources'), I('ph:uitests:frameworks'), I('cl:uitests'), I('cfg:utd'), I('cfg:utr')
UDEP, UPROXY = I('dep:uitests'), I('proxy:uitests')
# The app's -demoData launch argument reads this folder (ios/scripts/gen-demo-data.mjs): a folder reference, copied whole.
DEMO, DEMO_B = I('file:DemoData'), I('build:DemoData')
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
for f in tests:
    w(f'\t\t{I("build:test:"+f)} /* {f} in Sources */ = {{isa = PBXBuildFile; fileRef = {I("file:test:"+f)} /* {f} */; }};\n')
for f in uitests:
    w(f'\t\t{I("build:uitest:"+f)} /* {f} in Sources */ = {{isa = PBXBuildFile; fileRef = {I("file:uitest:"+f)} /* {f} */; }};\n')
w(f'\t\t{DEMO_B} /* DemoData in Resources */ = {{isa = PBXBuildFile; fileRef = {DEMO} /* DemoData */; }};\n')
for f in fixtures:
    w(f'\t\t{I("build:fixture:"+f)} /* {f} in Resources */ = {{isa = PBXBuildFile; fileRef = {I("file:fixture:"+f)} /* {f} */; }};\n')
w(f'\t\t{ASSETS_B} /* Assets.xcassets in Resources */ = {{isa = PBXBuildFile; fileRef = {ASSETS} /* Assets.xcassets */; }};\n')
w('/* End PBXBuildFile section */\n\n/* Begin PBXContainerItemProxy section */\n')
w(f'\t\t{TPROXY} /* PBXContainerItemProxy */ = {{\n\t\t\tisa = PBXContainerItemProxy;\n\t\t\tcontainerPortal = {PROJ} /* Project object */;\n\t\t\tproxyType = 1;\n\t\t\tremoteGlobalIDString = {TGT};\n\t\t\tremoteInfo = BorderlessPulse;\n\t\t}};\n')
w(f'\t\t{UPROXY} /* PBXContainerItemProxy */ = {{\n\t\t\tisa = PBXContainerItemProxy;\n\t\t\tcontainerPortal = {PROJ} /* Project object */;\n\t\t\tproxyType = 1;\n\t\t\tremoteGlobalIDString = {TGT};\n\t\t\tremoteInfo = BorderlessPulse;\n\t\t}};\n')
w('/* End PBXContainerItemProxy section */\n\n/* Begin PBXFileReference section */\n')
w(f'\t\t{XCT} /* BorderlessPulseTests.xctest */ = {{isa = PBXFileReference; explicitFileType = wrapper.cfbundle; includeInIndex = 0; path = BorderlessPulseTests.xctest; sourceTree = BUILT_PRODUCTS_DIR; }};\n')
w(f'\t\t{UXCT} /* BorderlessPulseUITests.xctest */ = {{isa = PBXFileReference; explicitFileType = wrapper.cfbundle; includeInIndex = 0; path = BorderlessPulseUITests.xctest; sourceTree = BUILT_PRODUCTS_DIR; }};\n')
for f in uitests:
    w(f'\t\t{I("file:uitest:"+f)} /* {f} */ = {{isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = {f}; sourceTree = "<group>"; }};\n')
w(f'\t\t{DEMO} /* DemoData */ = {{isa = PBXFileReference; lastKnownFileType = folder; path = DemoData; sourceTree = "<group>"; }};\n')
for f in tests:
    w(f'\t\t{I("file:test:"+f)} /* {f} */ = {{isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = {f}; sourceTree = "<group>"; }};\n')
for f in fixtures:
    w(f'\t\t{I("file:fixture:"+f)} /* {f} */ = {{isa = PBXFileReference; lastKnownFileType = text.json; path = {f}; sourceTree = "<group>"; }};\n')
w(f'\t\t{APP} /* BorderlessPulse.app */ = {{isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = BorderlessPulse.app; sourceTree = BUILT_PRODUCTS_DIR; }};\n')
w(f'\t\t{ASSETS} /* Assets.xcassets */ = {{isa = PBXFileReference; lastKnownFileType = folder.assetcatalog; path = Assets.xcassets; sourceTree = "<group>"; }};\n')
for f in src:
    b = os.path.basename(f)
    w(f'\t\t{I("file:"+f)} /* {b} */ = {{isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = {b}; sourceTree = "<group>"; }};\n')
w('/* End PBXFileReference section */\n\n/* Begin PBXFrameworksBuildPhase section */\n')
w(f'\t\t{FWPH} /* Frameworks */ = {{\n\t\t\tisa = PBXFrameworksBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t}};\n')
w(f'\t\t{TFWPH} /* Frameworks */ = {{\n\t\t\tisa = PBXFrameworksBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t}};\n')
w(f'\t\t{UFWPH} /* Frameworks */ = {{\n\t\t\tisa = PBXFrameworksBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t}};\n')
w('/* End PBXFrameworksBuildPhase section */\n\n/* Begin PBXGroup section */\n')
def group(id, name, children, path=None):
    w(f'\t\t{id} /* {name} */ = {{\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = (\n')
    for cid, cn in children: w(f'\t\t\t\t{cid} /* {cn} */,\n')
    w('\t\t\t);\n' + (f'\t\t\tpath = {path};\n' if path else (f'\t\t\tname = {name};\n' if name != '' else '')) + '\t\t\tsourceTree = "<group>";\n\t\t};\n')
top = [f for f in src if '/' not in f]; views = [f for f in src if f.startswith('Views/')]
assert len(top) + len(views) == len(src)
group(MAIN, '', [(GRP, 'BorderlessPulse'), (TGRP, 'BorderlessPulseTests'), (UGRP, 'BorderlessPulseUITests'), (PRODS, 'Products')])
group(GRP, 'BorderlessPulse', [(I('file:'+f), f) for f in top] + [(VIEWS, 'Views'), (ASSETS, 'Assets.xcassets'), (DEMO, 'DemoData')], path='BorderlessPulse')
group(TGRP, 'BorderlessPulseTests', [(I('file:test:'+f), f) for f in tests] + [(FIXGRP, 'Fixtures')], path='BorderlessPulseTests')
group(UGRP, 'BorderlessPulseUITests', [(I('file:uitest:'+f), f) for f in uitests], path='BorderlessPulseUITests')
group(FIXGRP, 'Fixtures', [(I('file:fixture:'+f), f) for f in fixtures], path='Fixtures')
group(PRODS, 'Products', [(APP, 'BorderlessPulse.app'), (XCT, 'BorderlessPulseTests.xctest'), (UXCT, 'BorderlessPulseUITests.xctest')])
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
\t\t{TTGT} /* BorderlessPulseTests */ = {{
\t\t\tisa = PBXNativeTarget;
\t\t\tbuildConfigurationList = {TCL2} /* Build configuration list for PBXNativeTarget "BorderlessPulseTests" */;
\t\t\tbuildPhases = (
\t\t\t\t{TSRCPH} /* Sources */,
\t\t\t\t{TFWPH} /* Frameworks */,
\t\t\t\t{TRESPH} /* Resources */,
\t\t\t);
\t\t\tbuildRules = (
\t\t\t);
\t\t\tdependencies = (
\t\t\t\t{TDEP} /* PBXTargetDependency */,
\t\t\t);
\t\t\tname = BorderlessPulseTests;
\t\t\tproductName = BorderlessPulseTests;
\t\t\tproductReference = {XCT} /* BorderlessPulseTests.xctest */;
\t\t\tproductType = "com.apple.product-type.bundle.unit-test";
\t\t}};
\t\t{UTGT} /* BorderlessPulseUITests */ = {{
\t\t\tisa = PBXNativeTarget;
\t\t\tbuildConfigurationList = {UCL} /* Build configuration list for PBXNativeTarget "BorderlessPulseUITests" */;
\t\t\tbuildPhases = (
\t\t\t\t{USRCPH} /* Sources */,
\t\t\t\t{UFWPH} /* Frameworks */,
\t\t\t);
\t\t\tbuildRules = (
\t\t\t);
\t\t\tdependencies = (
\t\t\t\t{UDEP} /* PBXTargetDependency */,
\t\t\t);
\t\t\tname = BorderlessPulseUITests;
\t\t\tproductName = BorderlessPulseUITests;
\t\t\tproductReference = {UXCT} /* BorderlessPulseUITests.xctest */;
\t\t\tproductType = "com.apple.product-type.bundle.ui-testing";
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
\t\t\t\t\t{TTGT} = {{
\t\t\t\t\t\tCreatedOnToolsVersion = 16.0;
\t\t\t\t\t\tTestTargetID = {TGT};
\t\t\t\t\t}};
\t\t\t\t\t{UTGT} = {{
\t\t\t\t\t\tCreatedOnToolsVersion = 16.0;
\t\t\t\t\t\tTestTargetID = {TGT};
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
\t\t\t\t{TTGT} /* BorderlessPulseTests */,
\t\t\t\t{UTGT} /* BorderlessPulseUITests */,
\t\t\t);
\t\t}};
/* End PBXProject section */

/* Begin PBXResourcesBuildPhase section */
\t\t{RESPH} /* Resources */ = {{
\t\t\tisa = PBXResourcesBuildPhase;
\t\t\tbuildActionMask = 2147483647;
\t\t\tfiles = (
\t\t\t\t{ASSETS_B} /* Assets.xcassets in Resources */,
\t\t\t\t{DEMO_B} /* DemoData in Resources */,
\t\t\t);
\t\t\trunOnlyForDeploymentPostprocessing = 0;
\t\t}};
'''
)
w(f'\t\t{TRESPH} /* Resources */ = {{\n\t\t\tisa = PBXResourcesBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n')
for f in fixtures: w(f'\t\t\t\t{I("build:fixture:"+f)} /* {f} in Resources */,\n')
w(f'''\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t}};
/* End PBXResourcesBuildPhase section */

/* Begin PBXSourcesBuildPhase section */
\t\t{SRCPH} /* Sources */ = {{
\t\t\tisa = PBXSourcesBuildPhase;
\t\t\tbuildActionMask = 2147483647;
\t\t\tfiles = (
''')
for f in src: w(f'\t\t\t\t{I("build:"+f)} /* {os.path.basename(f)} in Sources */,\n')
w('\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t};\n')
w(f'\t\t{TSRCPH} /* Sources */ = {{\n\t\t\tisa = PBXSourcesBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n')
for f in tests: w(f'\t\t\t\t{I("build:test:"+f)} /* {f} in Sources */,\n')
w('\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t};\n')
w(f'\t\t{USRCPH} /* Sources */ = {{\n\t\t\tisa = PBXSourcesBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n')
for f in uitests: w(f'\t\t\t\t{I("build:uitest:"+f)} /* {f} in Sources */,\n')
w('\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t};\n/* End PBXSourcesBuildPhase section */\n\n/* Begin PBXTargetDependency section */\n')
w(f'\t\t{TDEP} /* PBXTargetDependency */ = {{\n\t\t\tisa = PBXTargetDependency;\n\t\t\ttarget = {TGT} /* BorderlessPulse */;\n\t\t\ttargetProxy = {TPROXY} /* PBXContainerItemProxy */;\n\t\t}};\n')
w(f'\t\t{UDEP} /* PBXTargetDependency */ = {{\n\t\t\tisa = PBXTargetDependency;\n\t\t\ttarget = {TGT} /* BorderlessPulse */;\n\t\t\ttargetProxy = {UPROXY} /* PBXContainerItemProxy */;\n\t\t}};\n')
w('/* End PBXTargetDependency section */\n\n/* Begin XCBuildConfiguration section */\n')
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
# The unit tests run inside the app (TEST_HOST), with @testable import BorderlessPulse.
ttgt = {
 'BUNDLE_LOADER': '"$(TEST_HOST)"', 'CODE_SIGN_STYLE': 'Automatic', 'DEVELOPMENT_TEAM': '""', 'GENERATE_INFOPLIST_FILE': 'YES',
 'PRODUCT_BUNDLE_IDENTIFIER': 'dev.cyclebyte.borderless.pulse.tests', 'PRODUCT_NAME': '"$(TARGET_NAME)"',
 'SWIFT_EMIT_LOC_STRINGS': 'NO', 'TARGETED_DEVICE_FAMILY': '"1,2"',
 'TEST_HOST': '"$(BUILT_PRODUCTS_DIR)/BorderlessPulse.app/$(BUNDLE_EXECUTABLE_FOLDER_PATH)/BorderlessPulse"',
}
# The UI tests launch the app (TEST_TARGET_NAME) as a separate process; they do not import it.
utgt = {
 'CODE_SIGN_STYLE': 'Automatic', 'DEVELOPMENT_TEAM': '""', 'GENERATE_INFOPLIST_FILE': 'YES',
 'PRODUCT_BUNDLE_IDENTIFIER': 'dev.cyclebyte.borderless.pulse.uitests', 'PRODUCT_NAME': '"$(TARGET_NAME)"',
 'SWIFT_EMIT_LOC_STRINGS': 'NO', 'TARGETED_DEVICE_FAMILY': '"1,2"', 'TEST_TARGET_NAME': 'BorderlessPulse',
}
def cfg(id, name, s):
    w(f'\t\t{id} /* {name} */ = {{\n\t\t\tisa = XCBuildConfiguration;\n\t\t\tbuildSettings = {{\n')
    for k in sorted(s): w(f'\t\t\t\t{k} = {s[k]};\n')
    w(f'\t\t\t}};\n\t\t\tname = {name};\n\t\t}};\n')
cfg(PD, 'Debug', dbg); cfg(PR, 'Release', rel); cfg(TD, 'Debug', tgt); cfg(TR, 'Release', tgt); cfg(TTD, 'Debug', ttgt); cfg(TTR, 'Release', ttgt); cfg(UTD, 'Debug', utgt); cfg(UTR, 'Release', utgt)
w('/* End XCBuildConfiguration section */\n\n/* Begin XCConfigurationList section */\n')
for id, what, d, r, nm in [(PCL, 'PBXProject', PD, PR, 'BorderlessPulse'), (TCL, 'PBXNativeTarget', TD, TR, 'BorderlessPulse'), (TCL2, 'PBXNativeTarget', TTD, TTR, 'BorderlessPulseTests'), (UCL, 'PBXNativeTarget', UTD, UTR, 'BorderlessPulseUITests')]:
    w(f'\t\t{id} /* Build configuration list for {what} "{nm}" */ = {{\n\t\t\tisa = XCConfigurationList;\n\t\t\tbuildConfigurations = (\n\t\t\t\t{d} /* Debug */,\n\t\t\t\t{r} /* Release */,\n\t\t\t);\n\t\t\tdefaultConfigurationIsVisible = 0;\n\t\t\tdefaultConfigurationName = Release;\n\t\t}};\n')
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
      <Testables>
         <TestableReference
            skipped = "NO">
            <BuildableReference
               BuildableIdentifier = "primary"
               BlueprintIdentifier = "{TTGT}"
               BuildableName = "BorderlessPulseTests.xctest"
               BlueprintName = "BorderlessPulseTests"
               ReferencedContainer = "container:BorderlessPulse.xcodeproj">
            </BuildableReference>
         </TestableReference>
         <TestableReference
            skipped = "NO">
            <BuildableReference
               BuildableIdentifier = "primary"
               BlueprintIdentifier = "{UTGT}"
               BuildableName = "BorderlessPulseUITests.xctest"
               BlueprintName = "BorderlessPulseUITests"
               ReferencedContainer = "container:BorderlessPulse.xcodeproj">
            </BuildableReference>
         </TestableReference>
      </Testables>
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
print(len(src), 'swift files,', len(tests), 'test files,', len(uitests), 'UI test files')
