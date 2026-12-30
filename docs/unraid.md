# Release the image and run it on Unraid

The image is public on Docker Hub: [`killkrt/youcrop`](https://hub.docker.com/r/killkrt/youcrop), for x86-64 (`linux/amd64`) only. It holds no data, cookies or passwords.

## Release a version

From `main`, with everything committed:

```sh
docker login          # once
deploy/release.sh
```

It pushes the same image as `latest` and as a version, `<date>-<commit>`.

## Install

1. On the server, make the data folder. The app does not run as root, so the folder must belong to Unraid's own user:

   ```sh
   mkdir -p /mnt/user/downloads/youcrop
   chown 99:100 /mnt/user/downloads/youcrop
   ```

2. Copy `deploy/unraid/my-youcrop.xml` to `/boot/config/plugins/dockerMan/templates-user/`.
3. In *Docker → Add Container*, choose the template `youcrop`, set the network and a free IP address, then *Apply*.

The page is at `http://<address>:3000`. It has no login: anyone who can reach the address can use the app, so do not open it to the internet. With an ipvlan or macvlan network, the server itself usually cannot reach that address: try it from another computer.

## Update

Release a version, then choose *apply update* on youcrop in the *Docker* tab. To go back, put an older version in place of `latest` in *Repository*.

yt-dlp updates itself at every start of the container: see [development.md](development.md#updates).
