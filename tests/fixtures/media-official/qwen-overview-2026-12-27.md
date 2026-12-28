# Image generation and editing

> Compare Qwen-Image, Wan, and Z-Image for text-to-image generation and editing. Choose by reference count, transparency, local edits, or image sequences.

<CardGroup cols={2}>
  <Card title="Generate and edit images with Qwen" href="/help/en/model-studio/qwen-image-edit-guide" img="https://g-adoc.alcasset.com/media/maas_docs/sfm/common/images/6a4b3c2d1e0f8afa.webp">
    Design day and night posters, render a room from a sketch, combine characters and scenery, or isolate an object on a transparent background.
  </Card>

  <Card title="Generate and edit images with Wan" href="/help/en/model-studio/wan-image-edit" img="https://g-adoc.alcasset.com/media/maas_docs/sfm/common/images/6a4b3c2d1e0f8a9e.webp">
    Edit two parts of a shop window, change a camera’s finish, set an illustration palette, or generate a series of product photos.
  </Card>
</CardGroup>

<div className="ig-tasks">
  <Link href="#e1a2c3d4e5f1b">Recommended models</Link>
  <Link href="#5bd93b7176yb7">Image dimensions and generation options</Link>
  <Link href="#6abae810fehug">Download and save images</Link>
</div>

## Text to image <span id="e1a2c3d4e5f02" /> <span id="1255ee2cf19kw" /> <span id="dfa91f4f9cf78" /> <span id="25f28e763f3kl" /> <span id="ebbf969e7aovj" />

- <span id="29c51b3b75zh5" /> [Qwen](/help/en/model-studio/qwen-image-edit-guide#image-create) — Specify the title, date, and layout of a poster. Qwen-Image 3.0 can arrange text and graphics in the same image.
- <span id="6c339bc578yf1" /> <span id="13d763d44729b" /> <span id="e1a2c3d4e5f0e" /> Use Wan 2.7 to [photograph a toy shop window](/help/en/model-studio/wan-image-edit#image-create), [compare two palettes in a beach scene](/help/en/model-studio/wan-image-edit#image-palette), or generate a series from text. For 4K, use wan2.7-image-pro with sequential generation off and no reference images.
- <span id="e1a2c3d4e5f05" /> [Z-Image](/help/en/model-studio/z-image-api-reference) — Use z-image-turbo to generate a single image quickly. It does not support editing.

## Image editing <span id="e1a2c3d4e5f15" />

- Use Qwen-Image to [edit text](/help/en/model-studio/qwen-image-edit-guide#image-edit) or [render a room from a sketch and two photos](/help/en/model-studio/qwen-image-edit-guide#image-compose). Version 3.0 accepts 1 to 3 reference images and 2.1 accepts 1 to 10.
- <span id="when-to-use-wan2-7-image-pro-instead-2" /> Use Wan 2.7 to [edit two areas at once](/help/en/model-studio/wan-image-edit#image-edit), [change a camera’s finish](/help/en/model-studio/wan-image-edit#image-blend), or [generate a series from one product photo](/help/en/model-studio/wan-image-edit#image-series). Supply 1 to 9 reference images and up to two bounding boxes per image.

## Recommended models <span id="e1a2c3d4e5f1b" />

Use Qwen-Image 2.1 to [combine four reference images](/help/en/model-studio/qwen-image-edit-guide#ec1bc82f88x04) or [isolate an object on a transparent background](/help/en/model-studio/qwen-image-edit-guide#image-alpha). To [interleave text and images](/help/en/model-studio/wan-image-edit#image-interleave), use wan2.6-image.

<table style={{ display: "table", tableLayout: "fixed", width: "100%" }}><colgroup><col style={{ width: "17.85%" }} /><col style={{ width: "26.91%" }} /><col style={{ width: "7.08%" }} /><col style={{ width: "7.08%" }} /><col style={{ width: "14.31%" }} /><col style={{ width: "26.77%" }} /></colgroup><thead><tr><th><p><strong>Model ID</strong></p></th><th><p><strong>Use cases</strong></p></th><th><p><strong>Text-to-image</strong></p></th><th><p><strong>Editing</strong></p></th><th><p><strong>Max outputs</strong></p></th><th><p><strong>Max pixels (square example)</strong></p></th></tr></thead><tbody><tr><td><p><code>qwen-image-3.0-pro</code></p></td><td><p>Complex layout generation, small text rendering, multilingual font support</p></td><td><p>Supported</p></td><td><p>Supported</p></td><td><p>6</p></td><td><p>2048x2048</p></td></tr><tr><td><p><code>qwen-image-3.0</code></p></td><td><p>A faster version of qwen-image-3.0-pro</p></td><td><p>Supported</p></td><td><p>Supported</p></td><td><p>6</p></td><td><p>2048x2048</p></td></tr><tr><td><p><code>wan2.7-image-pro</code></p></td><td><p>Text rendering, brand colors, character-consistent multi-image generation, multi-image editing</p></td><td><p>Supported</p></td><td><p>Supported</p></td><td><p>4 standard<br />Up to 12 per sequence</p></td><td><p>4096 × 4096 (text only, no sequence)<br />2048 × 2048 (editing or sequences)</p></td></tr><tr><td><p><code>wan2.7-image</code></p></td><td><p>Same features as the pro version, with faster generation and a lower maximum resolution (2048x2048).</p></td><td><p>Supported</p></td><td><p>Supported</p></td><td><p>4 standard<br />Up to 12 per sequence</p></td><td><p>2048x2048</p></td></tr><tr><td><p><code>z-image-turbo</code></p></td><td><p>Fast generation, low cost, photorealistic portraits</p></td><td><p>Supported</p></td><td><p>Not supported</p></td><td><p>1</p></td><td><p>2048x2048</p></td></tr></tbody></table>

## Set up an API call <span id="23ac07f22beyj" /> <span id="a4dd0712942sc" />

[Model Studio console](https://modelstudio.console.alibabacloud.com/model/experience/vision/imageGenerate)

<span id="52fe871aee8n2" /> <span id="4f225f454e7ml" /> Switch to the target region, choose a model, enter a prompt, and submit. For API calls, use a model, workspace, and API key from the same region. Set `DASHSCOPE_API_KEY` and replace `{WorkspaceId}` with the ID of a workspace in the same region.

[API Key](https://modelstudio.console.alibabacloud.com/ap-southeast-1/model/settings/api-key) · [Workspace ID](https://modelstudio.console.alibabacloud.com/ap-southeast-1/settings/workspace) · [Set environment variables](/help/en/model-studio/get-api-key#20b17d4430qvt) · [SDK](/help/en/model-studio/install-sdk) · [Base URL](/help/en/model-studio/base-url)

<span id="313139d6e2grg" /> <span id="c607cefafbqlb" /> In DashScope requests for Qwen and Wan 2.7, put one description in `input.messages[].content[].text`. Omit images for text-to-image requests. The OpenAI-compatible API for Qwen uses `prompt`.

Synchronous calls return the result directly. Asynchronous calls return a `task_id`. Query the task in the region where you submitted it, then download the images after it succeeds.

| Model          | Synchronous requests                                                                                                                                                                                                                                                                                               | Asynchronous submission and polling                                                               |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Qwen 3.0 / 2.1 | <span id="4df3fe32e3vgd" /> <span id="7ae4829529w3s" /> <span id="20d2a7a72bgev" /> <span id="df2869410f0yu" /> [DashScope](/help/en/model-studio/qwen-image-generation-and-editing-api-reference#6740266-sync-title) · [OpenAI](/help/en/model-studio/qwen-image-generation-and-editing-api-reference#6740266-openai-title) | [DashScope](/help/en/model-studio/qwen-image-generation-and-editing-api-reference#6740266-async-title) |
| Wan 2.7        | [DashScope](/help/en/model-studio/wan-image-generation-and-editing-api-reference#wan27-sync-title)                                                                                                                                                                                                                      | [DashScope](/help/en/model-studio/wan-image-generation-and-editing-api-reference#wan27-async-title)    |
| z-image-turbo  | [DashScope](/help/en/model-studio/z-image-api-reference#39337f0fd0wzt)                                                                                                                                                                                                                                                  | —                                                                                                 |

<Accordion title="DashScope CLI">
  ```bash
  export DASHSCOPE_HTTP_BASE_URL="https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com/api/v1"
  dashscope image-synthesis create -m qwen-image-3.0-pro -p "An open book with blue pages unfolding like waves on an ivory background" -n 1
  ```

  [DashScope SDK Expert](/help/en/model-studio/dashscope-sdk-expert)
</Accordion>

## Image dimensions and generation options <span id="5bd93b7176yb7" /> <span id="c54dc1e881m3s" />

<span id="527b35fad3899" /> <span id="c2090e0b5e6jf" /> Describe the subject, setting, and composition. Put exact text in quotes and specify its position and size. Check the result for missing or incorrect characters, especially in longer passages. [Text-to-image prompts](/help/en/model-studio/text-to-image-prompt)

<span id="ebc41fe492cyx" /> <span id="510ebce4f21ow" /> Use an asterisk in DashScope (`1024*1024`) and the letter x in the OpenAI-compatible API for Qwen (`1024x1024`). The examples below are grouped by aspect ratio. Size limits apply to the total pixel count.

| Text-to-image model  | Total pixel range       | Default     |
| -------------------- | ----------------------- | ----------- |
| Qwen-Image 3.0 / 2.1 | 512 × 512 – 2048 × 2048 | Automatic   |
| Qwen-Image 2.0       | 512 × 512 – 2048 × 2048 | 2048 × 2048 |
| wan2.7-image-pro     | 768 × 768 – 4096 × 4096 | 2K          |
| wan2.7-image         | 768 × 768 – 2048 × 2048 | 2K          |

For Qwen-Image, set `size` to the dimensions in the 2K column for your aspect ratio. For wan2.6-image, the `1K` preset applies only to standard editing. To specify a size for interleaved output, use explicit dimensions.

| Aspect ratio | 4K (wan2.7-image-pro) | 2K (Qwen-Image / Wan 2.7) | 1K (wan2.6-image) |
| ------------ | --------------------- | ------------------------- | ----------------- |
| 1:1          | 4096 × 4096           | 2048 × 2048               | 1280 × 1280       |
| 16:9         | 4096 × 2304           | 2688 × 1536               | 1696 × 960        |
| 9:16         | 2304 × 4096           | 1536 × 2688               | 960 × 1696        |
| 4:3          | 4096 × 3072           | 2368 × 1728               | 1472 × 1104       |
| 3:4          | 3072 × 4096           | 1728 × 2368               | 1104 × 1472       |

- <span id="5ad5ca93c187i" /> <span id="6c364c48a1nqa" /> **Qwen-Image 3.0 / 2.1** The model selects the size by default. For text-to-image generation, set `prompt_extend_mode` to `direct` or `agent`. Editing supports only `direct`.
- <span id="e3f4a5b6c7d50" /> <span id="d2e3f4a5b6c49" /> <span id="f0a1b2c3d4e57" /> <span id="e9f0a1b2c3d56" /> **Wan 2.7** Only wan2.7-image-pro supports 4K, with no image input and sequential mode off. In a sequence, `n` limits the number of images returned. Both palettes and thinking mode require sequential mode to be off. Thinking mode also requires text-only input. Sequences are limited to 2K.

<span id="fe3018ccc6uxn" /> <span id="48c952a2a6i70" /> <span id="bf1b2c3d4e7h3" /> <span id="bf1a2c3d4e7cp" /> Use sequential mode in Wan 2.7 for related scenes. For independent results, set `n` as described in the model’s API reference. The number and resolution of output images affect cost.

## Download and save images <span id="6abae810fehug" /> <span id="d25f3bf133oti" />

Temporary image URLs expire after 24 hours. Download images as soon as they are ready and copy them to your own storage, such as OSS, to keep them.

<span id="image-download-domains" /> **Download domains**. The OSS domains in temporary image URLs can change. If your firewall restricts outbound access, ask your account manager for the latest list of domains to allow.

For asynchronous jobs, poll every 3 seconds for the first 30 seconds, then increase the interval. Set a polling timeout. If you receive HTTP 429 or `Throttling`, reduce the request rate and check the [rate limits](/help/en/model-studio/rate-limit).

Use material you have permission to use. Check rights to trademarks, likenesses, and copyrighted content before publishing.

## FAQ <span id="c27080cae8905" /> <span id="43f8ca2fb2iow" />

**What should I do if an API call returns the `DataInspectionFailed` error?**

The input or output failed [content moderation](/help/en/model-studio/error-code#f836121381tv2). Check the error message, revise the prompt or reference images as needed, and try again.

**How do I clear the conversation content in the [Experience Center](https://modelstudio.console.alibabacloud.com/model/experience/vision/imageGenerate)?**

Click <strong>Clear conversation</strong> in the upper-right corner of the console.

### Error codes <span id="OajFO" /> <span id="3e1e579599soq" />

If a model call fails and returns an error message, see [Error codes](/help/en/model-studio/error-code) to troubleshoot the issue.

## API documentation <span id="189eed0801tx2" /> <span id="4ffbe17d0fd5t" />

[Pricing](/help/en/model-studio/model-pricing) · [Rate limits](/help/en/model-studio/rate-limit)

- [Qwen-Image 3.0 / 2.1](/help/en/model-studio/qwen-image-generation-and-editing-api-reference)
- Qwen-Image 2.0 · [Text-to-image](/help/en/model-studio/qwen-image-api) · [Image editing](/help/en/model-studio/qwen-image-edit-api)
- [Wan-Image Generation and Editing 2.7](/help/en/model-studio/wan-image-generation-and-editing-api-reference)
- [Wan-Image Generation and Editing 2.6](/help/en/model-studio/wan-image-generation-api-reference)
- [Wan 2.5 image editing](/help/en/model-studio/wan2-5-image-edit-api-reference)
- [Wan-Text-to-Image V2](/help/en/model-studio/text-to-image-v2-api-reference)
- [Text-to-Image Z-Image](/help/en/model-studio/z-image-api-reference)

## All models <span id="e1a2c3d4e5f6e" />

### Qwen Image <span id="e1a2c3d4e5fee" />

<table style={{ display: "table", tableLayout: "fixed", width: "100%" }}><colgroup><col style={{ width: "35.45%" }} /><col style={{ width: "11.71%" }} /><col style={{ width: "11.71%" }} /><col style={{ width: "17.72%" }} /><col style={{ width: "23.41%" }} /></colgroup><thead><tr><th><p><strong>Model ID</strong></p></th><th><p><strong>Text-to-image</strong></p></th><th><p><strong>Editing</strong></p></th><th><p><strong>Max outputs</strong></p></th><th><p><strong>Max pixels (square example)</strong></p></th></tr></thead><tbody><tr><td><p><code>qwen-image-2.1-pro</code></p></td><td><p>Supported</p></td><td><p>Supported</p></td><td><p>6</p></td><td><p>2048x2048</p></td></tr><tr><td><p><code>qwen-image-2.1-turbo</code></p></td><td><p>Supported</p></td><td><p>Supported</p></td><td><p>6</p></td><td><p>2048x2048</p></td></tr><tr><td><p><code>qwen-image-3.0-pro</code></p></td><td><p>Supported</p></td><td><p>Supported</p></td><td><p>6</p></td><td><p>2048x2048</p></td></tr><tr><td><p><code>qwen-image-3.0</code></p></td><td><p>Supported</p></td><td><p>Supported</p></td><td><p>6</p></td><td><p>2048x2048</p></td></tr><tr><td><p><code>qwen-image-2.0-pro</code></p></td><td><p>Supported</p></td><td><p>Supported</p></td><td><p>6</p></td><td><p>2048x2048</p></td></tr><tr><td><p><code>qwen-image-2.0-pro-2026-06-22</code></p></td><td><p>Supported</p></td><td><p>Supported</p></td><td><p>6</p></td><td><p>2048x2048</p></td></tr><tr><td><p><code>qwen-image-2.0-pro-2026-04-22</code></p></td><td><p>Supported</p></td><td><p>Supported</p></td><td><p>6</p></td><td><p>2048x2048</p></td></tr><tr><td><p><code>qwen-image-2.0-pro-2026-03-03</code></p></td><td><p>Supported</p></td><td><p>Supported</p></td><td><p>6</p></td><td><p>2048x2048</p></td></tr><tr><td><p><code>qwen-image-2.0</code></p></td><td><p>Supported</p></td><td><p>Supported</p></td><td><p>6</p></td><td><p>2048x2048</p></td></tr><tr><td><p><code>qwen-image-2.0-2026-03-03</code></p></td><td><p>Supported</p></td><td><p>Supported</p></td><td><p>6</p></td><td><p>2048x2048</p></td></tr></tbody></table>

### Wan <span id="e1a2c3d4e5f70" />

<table style={{ display: "table", tableLayout: "fixed", width: "100%" }}><colgroup><col style={{ width: "27.9%" }} /><col style={{ width: "11.05%" }} /><col style={{ width: "11.05%" }} /><col style={{ width: "22.24%" }} /><col style={{ width: "27.76%" }} /></colgroup><thead><tr><th><p><strong>Model ID</strong></p></th><th><p><strong>Text-to-image</strong></p></th><th><p><strong>Editing</strong></p></th><th><p><strong>Max outputs</strong></p></th><th><p><strong>Max pixels (square example)</strong></p></th></tr></thead><tbody><tr><td><p><code>wan2.7-image-pro</code></p></td><td><p>Supported</p></td><td><p>Supported</p></td><td><p>4 standard<br />Up to 12 per sequence</p></td><td><p>4096 × 4096 (text only, no sequence)<br />2048 × 2048 (editing or sequences)</p></td></tr><tr><td><p><code>wan2.7-image</code></p></td><td><p>Supported</p></td><td><p>Supported</p></td><td><p>4 standard<br />Up to 12 per sequence</p></td><td><p>2048x2048</p></td></tr><tr><td><p><code>wan2.6-t2i</code></p></td><td><p>Supported</p></td><td><p>Not supported</p></td><td><p>4</p></td><td><p>1440x1440</p></td></tr><tr><td><p><code>wan2.6-image</code></p></td><td><p>Interleaved output</p></td><td><p>Supported</p></td><td><p>4 (Editing)<br />5 (Interleaved output)</p></td><td><p>2048 × 2048 (Editing)<br />1280 × 1280 (Interleaved output)</p></td></tr><tr><td><p><code>wan2.5-t2i-preview</code></p></td><td><p>Supported</p></td><td><p>Not supported</p></td><td><p>4</p></td><td><p>1440x1440</p></td></tr><tr><td><p><code>wan2.5-i2i-preview</code></p></td><td><p>Not supported</p></td><td><p>Supported</p></td><td><p>4</p></td><td><p>1280x1280</p></td></tr><tr><td><p><code>wan2.2-t2i-plus</code></p></td><td><p>Supported</p></td><td><p>Not supported</p></td><td><p>4</p></td><td><p>1440x1440</p></td></tr><tr><td><p><code>wan2.2-t2i-flash</code></p></td><td><p>Supported</p></td><td><p>Not supported</p></td><td><p>4</p></td><td><p>1440x1440</p></td></tr><tr><td><p><code>wan2.1-t2i-plus</code></p></td><td><p>Supported</p></td><td><p>Not supported</p></td><td><p>4</p></td><td><p>1440x1440</p></td></tr><tr><td><p><code>wan2.1-t2i-turbo</code></p></td><td><p>Supported</p></td><td><p>Not supported</p></td><td><p>4</p></td><td><p>1440x1440</p></td></tr><tr><td colSpan={5}><p><strong>Legacy</strong></p></td></tr><tr><td><p><code>wanx2.1-imageedit</code></p> <blockquote>Available only in the China (Beijing) region</blockquote></td><td><p>Not supported</p></td><td><p>Supported</p></td><td><p>1</p></td><td><p>1024x1024</p></td></tr></tbody></table>

### Z-Image <span id="e1a2c3d4e60a3" />

<table style={{ display: "table", tableLayout: "fixed", width: "100%" }}><colgroup><col style={{ width: "31.25884%" }} /><col style={{ width: "12.446959%" }} /><col style={{ width: "12.446959%" }} /><col style={{ width: "18.811881%" }} /><col style={{ width: "25.035361%" }} /></colgroup><thead><tr><th><p><strong>Model ID</strong></p></th><th><p><strong>Text-to-image</strong></p></th><th><p><strong>Editing</strong></p></th><th><p><strong>Max outputs</strong></p></th><th><p><strong>Max pixels (square example)</strong></p></th></tr></thead><tbody><tr><td><p><code>z-image-turbo</code></p></td><td><p>Supported</p></td><td><p>Not supported</p></td><td><p>1</p></td><td><p>2048x2048</p></td></tr></tbody></table>