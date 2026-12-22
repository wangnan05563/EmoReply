import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// 构建产物统一落在工程外的 release 目录；必须在 android {} 之前设置，
// 否则 getDefaultProguardFile() 仍按默认 app/build 解析，R8 找不到默认规则文件。
layout.buildDirectory.set(rootProject.projectDir.parentFile.resolve("release/build/app"))

// 生产签名配置：密钥库与口令不入库，只从本机外部 properties 读取。
// 解析顺序：-Pemoreply.keystoreProperties → 环境变量 EMOREPLY_KEYSTORE_PROPERTIES
//          → local.properties 的 emoreply.keystoreProperties → 本机约定路径 D:/tools/keys/emoreply-release.properties。
// properties 格式与 D:\tools\keys 下既有密钥一致：storeFile / storePassword / keyAlias / keyPassword。
fun loadReleaseSigning(): Properties? {
    val candidates = mutableListOf<java.io.File>()
    (project.findProperty("emoreply.keystoreProperties") as String?)?.let { candidates += project.file(it) }
    System.getenv("EMOREPLY_KEYSTORE_PROPERTIES")?.let { candidates += project.file(it) }
    val localProps = project.file("local.properties")
    if (localProps.isFile) {
        val lp = Properties().apply { localProps.inputStream().use { load(it) } }
        lp.getProperty("emoreply.keystoreProperties")?.let { candidates += project.file(it) }
    }
    candidates += project.file("D:/tools/keys/emoreply-release.properties")
    for (f in candidates.distinct()) {
        if (!f.isFile) continue
        val p = Properties().apply { f.inputStream().use { load(it) } }
        val store = p.getProperty("storeFile")?.let { project.file(it) }
        if (store == null || !store.isFile) continue
        if (p.getProperty("storePassword").isNullOrEmpty() || p.getProperty("keyAlias").isNullOrEmpty()) continue
        return p
    }
    return null
}

val releaseSigningProps = loadReleaseSigning()
// 生产签名缺失时默认中止 release 打包（避免误把 debug 签名的包当正式包分发）；
// 仅本机冒烟可显式加 -PemoreplyAllowDebugSigning=true 回退 debug 签名。
val allowDebugSigning = (project.findProperty("emoreplyAllowDebugSigning") as String?)?.toBoolean() == true
if (releaseSigningProps == null) {
    gradle.taskGraph.whenReady {
        if (!allowDebugSigning && allTasks.any { it.path == ":app:packageRelease" }) {
            throw GradleException(
                "[signing] 缺少生产签名配置：release 打包已中止。" +
                    "请准备 D:/tools/keys/emoreply-release.properties（或用 -Pemoreply.keystoreProperties / " +
                    "EMOREPLY_KEYSTORE_PROPERTIES 指定）；仅本机自测可加 -PemoreplyAllowDebugSigning=true 回退 debug 签名。",
            )
        }
    }
    logger.warn(
        "[signing] 未找到生产签名配置（D:/tools/keys/emoreply-release.properties 等候选路径均不可用），" +
            "release 将回退 debug 签名，产物仅可用于本机自测、不可对外分发。",
    )
}

android {
    namespace = "com.emoreply.poc"
    compileSdk = 35
    // 本机 build-tools 仅有 34.0.0（镜像无 r35），AGP 8.7 允许使用该版本
    buildToolsVersion = "34.0.0"

    // 默认出 arm64-v8a 真机包；模拟器可用 -Pabi=x86_64 或 -PtargetAbi=x86_64。
    // 两个属性都兼容：历史脚本使用 targetAbi，早期文档使用 abi。
    val targetAbi = (project.findProperty("targetAbi") as String?)
        ?: (project.findProperty("abi") as String?)
        ?: "arm64-v8a"

    defaultConfig {
        applicationId = "com.emoreply.poc"
        minSdk = 26
        targetSdk = 35
        versionCode = 254701
        versionName = "20261222-001"
        // T01124：截图 OCR POC 仅 arm64 真机（三星 S 系列），控制 .so 体积；
        // T06065 起支持 -Pabi=x86_64 出模拟器包。
        ndk {
            abiFilters += listOf(targetAbi)
        }
    }

    // 生产签名：命中外部 properties 时创建 release 签名配置，否则 release 回退 debug 签名。
    signingConfigs {
        if (releaseSigningProps != null) {
            create("release") {
                storeFile = project.file(releaseSigningProps.getProperty("storeFile"))
                storePassword = releaseSigningProps.getProperty("storePassword")
                keyAlias = releaseSigningProps.getProperty("keyAlias")
                keyPassword = releaseSigningProps.getProperty("keyPassword")
                enableV1Signing = true
                enableV2Signing = true
                enableV3Signing = true
            }
        }
    }

    buildTypes {
        release {
            // S7204：发布包必须开启 R8 压缩/混淆，避免反编译直接读出业务逻辑。
            // 依赖库 JNI 规则见 proguard-rules.pro。
            isMinifyEnabled = true
            signingConfig = signingConfigs.findByName("release")
                ?: if (allowDebugSigning) signingConfigs.getByName("debug") else null
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
    }

    // T06072：端侧 LLM 依赖已移除；保留 META-INF 去重，避免其他 AAR 传递资源在打包时冲突。
    packagingOptions {
        resources.excludes += setOf(
            "META-INF/INDEX.LIST",
            "META-INF/DEPENDENCIES",
            "META-INF/LICENSE*",
            "META-INF/NOTICE*",
            "META-INF/*.SF",
            "META-INF/*.RSA",
            "META-INF/*.DSA",
        )
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    // T05736（APK 名称前缀）：AGP 8.7 已从 VariantOutput 移除 outputFileName，
    // 无法在 Gradle 构建脚本内直接改名；故交付物前缀改由构建脚本在产出后复制/改名实现
    // （见 scripts/setup-and-build-android.ps1：Gradle 产物 app-debug.apk -> 带品牌与版本号的
    // 构建产出/交付物，poc/debug 等标识保持原样）。产品 logo 图标替换见 res/ 覆盖。
}

// 构建产物目录已在 android {} 之前设置，避免默认 ProGuard 路径与重定向目录不一致。

dependencies {
    implementation("androidx.core:core-ktx:${property("depCoreKtxVersion")}")
    implementation("androidx.appcompat:appcompat:${property("depAppcompatVersion")}")
    // T01088：Material3 组件体系（卡片 / TextInputLayout / Snackbar / MaterialSwitch / 对话框）
    implementation("com.google.android.material:material:${property("depMaterialVersion")}")
    // T01124：微信截图读屏 POC——端侧 OCR 已切换为内置 PP-OCRv6-tiny（T06065）。
    // ML Kit 依赖已移除，避免两套 OCR 资产同时进包。
    implementation(project(":ppocr-sdk"))
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:${property("depCoroutinesVersion")}")
    // T06072：端侧离线 LLM（MediaPipe tasks-genai）已移除，仅保留云端生成；离线 OCR 仍由 ppocr-sdk 提供。
    // T03722：首启走马灯介绍页轮播容器
    implementation("androidx.viewpager2:viewpager2:${property("depViewpager2Version")}")
}