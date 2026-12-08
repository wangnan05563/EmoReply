plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.paddle.ocr"
    compileSdk = 35

    defaultConfig {
        minSdk = 26
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            consumerProguardFiles("proguard-rules.pro")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlin {
        compilerOptions {
            jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
        }
    }
}

dependencies {
    implementation("com.microsoft.onnxruntime:onnxruntime-android:${property("ppocrOnnxRuntimeVersion")}")
    implementation("org.opencv:opencv:${property("ppocrOpenCvVersion")}")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:${property("depCoroutinesVersion")}")
    implementation("androidx.core:core-ktx:${property("ppocrCoreKtxVersion")}")
}
