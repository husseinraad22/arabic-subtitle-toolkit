import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    kotlin("jvm") version "2.0.21"
}

group = "io.github.husseinraad22"
version = "0.2.0"

kotlin {
    explicitApi()
    compilerOptions {
        // Java 8 bytecode, so apps with an old minSdk can use it.
        jvmTarget.set(JvmTarget.JVM_1_8)
    }
}

java {
    sourceCompatibility = JavaVersion.VERSION_1_8
    targetCompatibility = JavaVersion.VERSION_1_8
}

dependencies {
    testImplementation("junit:junit:4.13.2")
    testImplementation("com.google.code.gson:gson:2.10.1")
}

tasks.test {
    // The test cases are shared with the JavaScript version.
    inputs.file("../test/fixtures.json")
}
