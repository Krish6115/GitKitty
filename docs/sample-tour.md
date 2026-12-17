# How does Kitty keep a tour running when GitHub changes pages?

Click **Tour this repo** and Kitty opens the first file while the rest of the tour is still arriving. That leaves a puzzle. If the original page disappears, who keeps listening?

Follow the request through three files in GitKitty. This sample runs entirely in GitHub. You can open each source link in a new tab.

### 1. [The page opens the first file](../kitty/extension/src/content/useTour.ts#L105-L127)

Find `port.disconnect()`. As soon as Kitty hears `first-step`, it closes its connection to the extension’s background worker, reads the saved tour and navigates to the first file.

**What to notice** — The page can leave before the server finishes writing the tour.

### 2. [The background worker keeps listening](../kitty/extension/src/background/index.ts#L83-L100)

Look at the `started` flag. Before the first step, disconnecting cancels the request. After that step, a disconnect is expected. The worker keeps reading the [server’s stream](../kitty/extension/src/background/index.ts#L41-L67) and saves each update in Chrome’s session storage.

**Try a change in your head** — If every disconnect cancelled the request, opening the first file would cut off the rest of the tour.

### 3. [The finished tour remembers your place](../kitty/extension/src/shared/tour.ts#L99-L107)

Suppose you skip ahead to a test file while Kitty is still filling in the explanations. The final list might put that file in a different position. For the same repository and commit, `finishState` looks up the file by path and moves your bookmark with it.

## Check your understanding

You’re reading the third file when the finished tour arrives. That file is now fifth. Which file does Kitty show?

<details>
<summary>The first file</summary>

Kitty starts at the beginning if it can’t find the old path. Here the path still exists. Look at the last two lines of <code>finishState</code>.

</details>

<details>
<summary>The third file</summary>

That would keep the old position but change what you’re reading. Kitty uses the old position to find the path, then searches for that path in the new list.

</details>

<details>
<summary>The fifth file</summary>

Correct. The file moved, so Kitty updates <code>currentIndex</code> to 4. The list starts at zero.

</details>

[Install Kitty](../README.md#install-kitty) to tour a repository of your choice. Open it on GitHub, click the cat and choose **Tour this repo**.
