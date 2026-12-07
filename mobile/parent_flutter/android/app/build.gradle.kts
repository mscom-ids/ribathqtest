import java.io.File
import java.io.FileInputStream
import java.security.MessageDigest
import java.util.Properties

plugins {
    id("com.android.application")
    id("kotlin-android")
    id("dev.flutter.flutter-gradle-plugin")
    id("com.google.gms.google-services")
}

val keystoreProperties = Properties()
val keystorePropertiesFile = rootProject.file("key.properties")
if (keystorePropertiesFile.exists()) {
    FileInputStream(keystorePropertiesFile).use { stream ->
        keystoreProperties.load(stream)
    }
}

android {
    namespace = "com.ribath.parent"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    signingConfigs {
        if (keystorePropertiesFile.exists()) {
            create("release") {
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
                storeFile = file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
            }
        }
    }

    defaultConfig {
        applicationId = "com.ribath.parent"
        minSdk = 24
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    buildTypes {
        release {
            signingConfig = if (keystorePropertiesFile.exists()) {
                signingConfigs.getByName("release")
            } else {
                signingConfigs.getByName("debug")
            }
        }
    }
}

flutter {
    source = "../.."
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")
}

android.applicationVariants.all {
    val variant = this
    variant.assembleProvider.configure {
        doLast {
            val flutterApkDir = layout.buildDirectory.dir("outputs/flutter-apk").get().asFile
            val primaryApk = File(flutterApkDir, "app-${variant.buildType.name}.apk")
            val fallbackApk = File(layout.buildDirectory.dir("outputs/apk/${variant.buildType.name}").get().asFile, "app-${variant.buildType.name}.apk")
            val srcApk = if (primaryApk.exists()) primaryApk else fallbackApk
            if (srcApk.exists()) {
                flutterApkDir.mkdirs()
                val safeVersion = (variant.versionName ?: "1.0.2").trim()
                val suffix = if (variant.buildType.name == "release") "" else "-${variant.buildType.name}"
                val destApk = File(flutterApkDir, "Ribathul Quran v$safeVersion$suffix.apk")
                srcApk.copyTo(destApk, overwrite = true)
                val sha1 = MessageDigest.getInstance("SHA-1")
                    .digest(destApk.readBytes())
                    .joinToString("") { "%02x".format(it) }
                File(flutterApkDir, "${destApk.name}.sha1").writeText("$sha1  ${destApk.name}\n")
            }
        }
    }
}
