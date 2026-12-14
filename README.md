# ბაბუს გარგარი

The Georgian public site runs on GitHub Pages. The admin server runs on the Lenovo mini PC and publishes event details to the repository. Google Forms receives the registration responses.

## Preview on the Lenovo

Install Node.js 22 or newer. The server uses Node’s built-in modules.

From the repository root, create a local `.env` containing the following line, with a unique password of at least 12 characters.

```dotenv
GARGARI_ADMIN_PASSWORD="replace with your own password"
```

Start the server.

```sh
node --env-file=.env admin/server.mjs
```

Open `http://127.0.0.1:8084/` for the public preview or `http://127.0.0.1:8084/admin` to sign in. With only the password configured, the admin saves to the local `events.json`. Keep test events out of the live repository.

## Start automatically on Ubuntu

Keep the server's settings in `.env` in the repository root. Stop any foreground copy of the server with `Ctrl+C`, then run the installer as the regular Ubuntu user who owns the site files.

```sh
node admin/server.mjs --install-service
```

The installer uses `sudo` to write and enable `gargari.service`. It starts the service now and configures it to start at boot. Run the installer again if you move the repository or change the path to Node.js.

```sh
sudo systemctl status gargari.service --no-pager
sudo journalctl -u gargari.service -n 50 --no-pager
sudo systemctl restart gargari.service
```

Restart the service after pulling code updates or changing `.env`.

### Serve the site through Cloudflare Tunnel

Set the public HTTPS origin in the Lenovo's `.env` and restart `gargari.service`. For `gargari.fun`, use `GARGARI_ADMIN_ORIGIN=https://gargari.fun`.

In the tunnel's published application route for `gargari.fun`, use `http://127.0.0.1:8084` as the service URL and set **Additional application settings → HTTP → HTTP Host Header** to `gargari.fun`. If you set `GARGARI_PORT`, use that port in the service URL. [Cloudflare origin settings](https://developers.cloudflare.com/tunnel/reference/origin-parameters/#httphostheader)

If the app reports a hostname mismatch, test the origin directly on the Lenovo. Expect HTTP 200 when the service is running and has loaded the matching public hostname.

```sh
curl -sS -o /dev/null -w '%{http_code}\n' -H 'Host: gargari.fun' http://127.0.0.1:8084/
```

## Publish the public site

1. Push the site files and `events.json` to the repository’s publishing branch.
2. In the repository’s **Settings → Pages**, select **Deploy from a branch**, then choose the publishing branch and **/(root)**. [GitHub Pages setup](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
3. Create a fine-grained personal access token for this repository with **Contents: Read and write**. Use an account allowed to commit to the publishing branch. [GitHub Contents API permissions](https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents)
4. Add the following values to the Lenovo’s local `.env` and restart the server. Use the same branch selected in Pages settings.

```dotenv
GARGARI_GITHUB_REPOSITORY="owner/repository"
GARGARI_GITHUB_BRANCH="main"
GARGARI_GITHUB_TOKEN="replace with your repository token"
```

Commit only public event details to `events.json`. The admin reads and updates the branch’s copy directly. After a save, allow a few minutes for Pages to deploy and then check the Events section. The public site keeps serving the last deployed schedule when the Lenovo is offline.

With the default loopback configuration, you can use the admin panel from another computer with SSH access to the Lenovo. Forward port 8084 and open `http://127.0.0.1:8084/admin` locally.

```sh
ssh -N -L 8084:127.0.0.1:8084 your-user@your-lenovo
```

For admin access from a phone, you can place it behind an authenticated or private HTTPS reverse proxy on the Lenovo. Configure the proxy to pass its public `Host` header to `127.0.0.1:8084` and set `GARGARI_ADMIN_ORIGIN` to the exact HTTPS origin, for example `https://admin.example.com`. `GARGARI_PORT` changes the listening port if needed.

## Add a workshop

1. Create a Georgian Google Form and make the participant’s contact name, email, and phone required. Choose **Responder input** for email collection or make a required email question. Leave **Limit to 1 response** off and keep response summaries private. [Google Forms response settings](https://support.google.com/docs/answer/139706)
2. Publish the form for **Anyone with the link**, copy the **responder** link, and check that it opens while signed out. [Google Forms publishing and sharing](https://support.google.com/docs/answer/2839588)
3. In the admin panel, enter the title, description, start date and time in Tbilisi time, price in GEL (0 for free), total capacity, and responder link. Then publish.

The public site moves the event to its archive at the start time. The capacity is displayed as the total number of places. Use the form’s Responses settings to close registration when the event fills up or registration ends.

## Edit or delete a workshop

On the admin dashboard, find the workshop under **მომავალი ღონისძიებები** (upcoming events) or **წარსული ღონისძიებები** (past events). Choose **რედაქტირება** to edit its details, or **წაშლა** and confirm to remove it from the public schedule or archive. When rescheduling a past event for a future date, enter its price, capacity, and Google Forms responder link.

Deleting an event removes its website listing. The Google Form and its responses remain in Google Forms.

## Install on Android

Open the public HTTPS site in Chrome, open the three-dot menu, and choose **Install and create shortcut → Install**. Some Chrome versions show **Add to Home screen → Install**. The installed app opens in its own window. [Chrome installation help](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=en)

After an online visit, the homepage and previously loaded photos can open offline. Live event listings, registrations, and the admin dashboard require a connection.

Open `/admin` on the HTTPS site and choose the same Chrome menu action to install the admin app. Its home-screen icon is named **ადმინი** and opens the dashboard or sign-in page. If Chrome skips the automatic prompt because the public app is already installed, open `/admin` in a regular Chrome tab and use the menu. [Chrome guidance for apps sharing a domain](https://web.dev/articles/building-multiple-pwas-on-the-same-domain#additional_challenges_for_overlapping_and_nested_paths)
