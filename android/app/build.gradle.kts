plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}
android {
    namespace = "com.notqsho.notemetq"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.notqsho.notemetq"
        minSdk = 23
        targetSdk = 35
        versionCode = 90
        versionName = "0.9.0"
    }
    buildTypes {
        release { isMinifyEnabled = false }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}
