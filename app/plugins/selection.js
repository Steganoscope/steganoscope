// Puts "Broadcast" in the menu Android shows over selected text, in any app that offers other apps there.
// A small activity takes the selection and hands it to the app as if it had been shared.
const fs = require('node:fs');
const path = require('node:path');
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const NAME = 'BroadcastSelection';

const source = id => `package ${id}

import android.app.Activity
import android.content.Intent
import android.os.Bundle

class ${NAME} : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val text = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()
    if (!text.isNullOrEmpty()) {
      startActivity(Intent(this, MainActivity::class.java).apply {
        action = Intent.ACTION_SEND
        type = "text/plain"
        putExtra(Intent.EXTRA_TEXT, text)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      })
    }
    finish()
  }
}
`;

module.exports = config => {
  config = withAndroidManifest(config, c => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    app.activity = (app.activity ?? []).filter(a => a.$['android:name'] !== `.${NAME}`);
    app.activity.push({
      $: { 'android:name': `.${NAME}`, 'android:label': 'Broadcast', 'android:exported': 'true', 'android:theme': '@android:style/Theme.NoDisplay' },
      'intent-filter': [{
        action: [{ $: { 'android:name': 'android.intent.action.PROCESS_TEXT' } }],
        category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
        data: [{ $: { 'android:mimeType': 'text/plain' } }],
      }],
    });
    return c;
  });
  return withDangerousMod(config, ['android', c => {
    const id = c.android.package;
    const dir = path.join(c.modRequest.platformProjectRoot, 'app/src/main/java', ...id.split('.'));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${NAME}.kt`), source(id));
    return c;
  }]);
};
