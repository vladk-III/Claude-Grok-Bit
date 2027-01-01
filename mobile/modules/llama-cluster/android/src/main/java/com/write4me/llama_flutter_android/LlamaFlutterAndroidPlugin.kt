// JNI bindings for PrivateLM's llama.cpp wrapper (jni_wrapper.cpp, fetched by
// modules/llama-cluster/scripts/fetch-engine.sh). The C++ side names its
// functions after this class (Java_com_write4me_llama_1flutter_1android_
// LlamaFlutterAndroidPlugin_*), so the name stays; there is nothing Flutter
// about it. Adapted from PrivateLM, MIT License (see LICENSE-llama_flutter_android).
package com.write4me.llama_flutter_android

object LlamaFlutterAndroidPlugin {
    init {
        System.loadLibrary("llama_jni")
    }

    external fun nativeLoadModel(
        path: String,
        nThreads: Long,
        contextSize: Long,
        nGpuLayers: Long,
        progressCallback: (Double) -> Unit
    )

    external fun nativeGenerate(
        prompt: String,
        imagePath: String?,
        maxTokens: Long,
        temperature: Double,
        topP: Double,
        topK: Long,
        minP: Double,
        typicalP: Double,
        repeatPenalty: Double,
        frequencyPenalty: Double,
        presencePenalty: Double,
        repeatLastN: Long,
        mirostat: Long,
        mirostatTau: Double,
        mirostatEta: Double,
        seed: Long,
        penalizeNewline: Boolean,
        tokenCallback: (String) -> Unit
    )

    /** Returns null on success, otherwise why the vision file didn't load. */
    external fun nativeLoadMmproj(path: String, nThreads: Long): String?
    /** Thingkin patch: GBNF grammar for following generations (null clears it). */
    external fun nativeSetGrammar(grammar: String?)
    external fun nativeStop()
    external fun nativeFreeModel()
    external fun nativeGetTokensUsed(): Int
    external fun nativeGetContextSize(): Int
    external fun nativeClearContext()
    external fun nativeSetSystemPromptLength(length: Int)

    /** outStats[0] = Vulkan API version, outStats[1] = device-local memory bytes. */
    external fun nativeDetectGpu(outStats: LongArray): String?

    /** Loads the CPU backend variants (and the GPU one if allowed) from [libDir]. */
    external fun nativeInitBackends(libDir: String, allowGpu: Boolean): Boolean
}
