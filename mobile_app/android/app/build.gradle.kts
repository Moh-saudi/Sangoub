import java.util.Properties

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
    id("com.google.gms.google-services")
}

val releaseProperties = Properties()
val releasePropertiesFile = rootProject.file("key.properties")
if (releasePropertiesFile.isFile) {
    releasePropertiesFile.inputStream().use(releaseProperties::load)
} else {
    mapOf(
        "storeFile" to "SANGOUB_ANDROID_UPLOAD_KEYSTORE",
        "storePassword" to "SANGOUB_ANDROID_UPLOAD_STORE_PASSWORD",
        "keyAlias" to "SANGOUB_ANDROID_UPLOAD_KEY_ALIAS",
        "keyPassword" to "SANGOUB_ANDROID_UPLOAD_KEY_PASSWORD"
    ).forEach { (property, variable) ->
        providers.environmentVariable(variable).orNull?.let { releaseProperties.setProperty(property, it) }
    }
}

android {
    namespace = "com.el7lm.sangoub"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
        isCoreLibraryDesugaringEnabled = true
    }

    defaultConfig {
        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = "com.el7lm.sangoub"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        create("release") {
            storeFile = releaseProperties.getProperty("storeFile")?.let(rootProject::file)
            storePassword = releaseProperties.getProperty("storePassword")
            keyAlias = releaseProperties.getProperty("keyAlias")
            keyPassword = releaseProperties.getProperty("keyPassword")
        }
    }

    buildTypes { release { signingConfig = signingConfigs.getByName("release") } }
}

tasks.matching { it.name == "preReleaseBuild" }.configureEach {
    doFirst {
        val required = listOf("storeFile", "storePassword", "keyAlias", "keyPassword")
        check(required.all { !releaseProperties.getProperty(it).isNullOrBlank() } &&
            rootProject.file(releaseProperties.getProperty("storeFile")).isFile) {
            "Configure the Sangoub upload key in android/key.properties or the Android upload signing environment."
        }
    }
}

dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}
