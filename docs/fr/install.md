# Installer S3aled

![Prenez la machine que vous avez](../assets/fr/install.svg)

Il faut une dizaine de minutes, et savoir copier une commande. Trouvez votre situation :

| Vous avez | Suivez | Accessible aux autres |
| --- | --- | --- |
| Un ordinateur, pour essayer | [Sur votre ordinateur](#sur-votre-ordinateur) | Non |
| Windows, sans vouloir installer Docker | [Windows, sans Docker](#windows-sans-docker) | Non |
| Un serveur loué et un nom de domaine | [Sur un serveur, avec votre domaine](#sur-un-serveur-avec-votre-domaine) | Oui |
| Une machine à la maison et un nom de domaine | [Chez vous, par un tunnel Cloudflare](#chez-vous-par-un-tunnel-cloudflare) | Oui |
| Docker, et envie de tout régler vous-même | [Docker Compose, sans l'installateur](#docker-compose-sans-linstallateur) | Au choix |
| Un NAS Synology, QNAP ou autre | [Sur un NAS](#sur-un-nas) | Au choix |
| Un serveur web ou un proxy déjà en place | [Derrière votre proxy](#derrière-votre-proxy) | Oui |
| Un serveur Linux sans Docker | [Linux, sans Docker](#linux-sans-docker) | Oui |

> [!NOTE]
> Ces méthodes ont été essayées sur Windows 11, Ubuntu 24.04 et Fedora 45, mais pas encore sur macOS ni sur un vrai NAS : dites-nous [ce qui coince](https://github.com/Bastian-Noel/S3aled/issues).

> [!NOTE]
> Partout ailleurs que sur votre propre ordinateur, le site doit être en `https://`. Sinon, les navigateurs refusent de chiffrer les fichiers. Les méthodes ci-dessous s'en occupent, ou disent qui le fait.

## Sur votre ordinateur

1. Installez [Docker Desktop](https://www.docker.com/products/docker-desktop) et ouvrez-le une fois.
2. Lancez la commande de votre système.

   **Windows**, dans PowerShell :
   ```powershell
   irm https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.ps1 | iex
   ```
   **macOS ou Linux**, dans un terminal :
   ```sh
   curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.sh | sh
   ```
3. Répondez **1**, « On this computer only » (sur cet ordinateur seulement).
4. Ouvrez le lien affiché à la fin : il crée le premier compte. Voyez ensuite les [premiers pas](#premiers-pas).

Tout est dans le dossier `s3aled` de votre dossier personnel. Pour mettre à jour, relancez la même commande.

## Windows, sans Docker

1. Téléchargez `s3aled-windows.zip` depuis la [dernière version](https://github.com/Bastian-Noel/S3aled/releases/latest).
2. Clic droit, **Extraire tout**.
3. Dans le dossier, ouvrez `start.cmd`. Une fenêtre reste ouverte tant que S3aled tourne.
4. Copiez dans votre navigateur le lien affiché dans cette fenêtre : il crée le premier compte.

Fermez la fenêtre pour arrêter. Vos fichiers sont dans le dossier `data`, à côté de `start.cmd`. Sur macOS ou Linux, prenez `s3aled.tar.gz`, installez [Node.js 22.13 ou plus récent](https://nodejs.org), puis lancez `./start.sh`.

## Sur un serveur, avec votre domaine

Pour un serveur loué (VPS) sous Ubuntu, Debian ou un autre Linux.

1. **Le domaine.** Là où vous le gérez, ajoutez une ligne de type `A` : nom `fichiers`, valeur : l'adresse IP du serveur. Vous obtenez `fichiers.example.com`.
2. **Les ports.** Ouvrez 80 et 443 dans le pare-feu de votre hébergeur, s'il en a un.
3. **Docker.** Connectez-vous au serveur, puis :
   ```sh
   curl -fsSL https://get.docker.com | sh
   ```
4. **S3aled :**
   ```sh
   curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.sh | sh
   ```
5. Répondez **2**, puis donnez `fichiers.example.com`.

Le certificat `https://` est obtenu et renouvelé pour vous. Si la page ne s'ouvre pas tout de suite, attendez une minute : le domaine se propage peut-être encore.

<details>
<summary><b>La même chose sans question, pour un script</b></summary>

```sh
curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.sh \
  | S3ALED_MODE=domain S3ALED_DOMAIN=fichiers.example.com sh
```

`S3ALED_MODE` vaut `local`, `domain`, `tunnel` ou `proxy`. `S3ALED_DIR` change le dossier, `S3ALED_PORT` le port.
</details>

## Chez vous, par un tunnel Cloudflare

Aucun port à ouvrir sur la box, et l'adresse de votre domicile reste privée. Il faut un compte Cloudflare gratuit qui gère votre domaine.

1. Chez Cloudflare : **Zero Trust**, **Networks**, **Tunnels**, créez un tunnel.
2. Donnez-lui un nom public, par exemple `fichiers.example.com`, et le service `http://s3aled:8080`.
3. Copiez le jeton affiché : le long texte après `--token`.
4. Lancez la commande de [Sur votre ordinateur](#sur-votre-ordinateur), répondez **3**, donnez l'adresse, puis le jeton.

> [!WARNING]
> Cloudflare limite la taille d'une requête dans son offre gratuite. Les fichiers gardés dans **S3 ou R2** ne passent pas par le tunnel : ils ne sont pas concernés. Si vous gardez les fichiers sur le disque de cette machine, préférez R2 pour les gros.

## Docker Compose, sans l'installateur

L'installateur ne fait qu'écrire deux fichiers et démarrer Docker. Vous pouvez le faire vous-même.

1. Créez un dossier et prenez le fichier [`compose.yml`](../../compose.yml). Il n'y a rien à y modifier.
   ```sh
   mkdir s3aled && cd s3aled
   curl -fsSLO https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/compose.yml
   ```
2. À côté, créez un fichier nommé `.env` avec les lignes de votre situation :

   | Situation | `.env` |
   | --- | --- |
   | Cet ordinateur seulement | Aucun fichier à créer |
   | Un serveur et un domaine, `https://` compris | `PUBLIC_URL=https://fichiers.example.com`<br>`COMPOSE_PROFILES=https`<br>`S3ALED_DOMAIN=fichiers.example.com` |
   | Un tunnel Cloudflare | `PUBLIC_URL=https://fichiers.example.com`<br>`COMPOSE_PROFILES=tunnel`<br>`TUNNEL_TOKEN=…` |
   | Votre propre proxy | `PUBLIC_URL=https://fichiers.example.com` |
3. Démarrez. La dernière commande montre le lien du premier compte.
   ```sh
   docker compose up -d
   docker compose logs s3aled
   ```

Pour mettre à jour : `docker compose pull`, puis `docker compose up -d`. Les autres lignes possibles du `.env` (e-mails, PostgreSQL, disque…) sont dans [Réglages](settings.md).

<details>
<summary><b>Un seul fichier à coller, pour Portainer ou un serveur</b></summary>

Avec un domaine et son certificat. Remplacez les deux `fichiers.example.com`. Le domaine doit déjà mener au serveur, avec les ports 80 et 443 ouverts.

```yaml
services:
  s3aled:
    image: ghcr.io/bastian-noel/s3aled:latest
    restart: unless-stopped
    environment:
      PUBLIC_URL: https://fichiers.example.com
      TRUST_PROXY: "true"
    volumes:
      - data:/data

  https:
    image: caddy:2-alpine
    restart: unless-stopped
    command: caddy reverse-proxy --from fichiers.example.com --to s3aled:8080
    ports:
      - "80:80"
      - "443:443"
      - "443:443/udp"
    volumes:
      - certificates:/data
    depends_on:
      - s3aled

volumes:
  data:
  certificates:
```
</details>

<details>
<summary><b>L'image seule, sans Compose</b></summary>

Elle garde tout dans `/data` et écoute sur le port 8080 :

```sh
docker run -d --name s3aled --restart unless-stopped \
  -p 127.0.0.1:8080:8080 -v s3aled-data:/data \
  -e PUBLIC_URL=http://localhost:8080 \
  ghcr.io/bastian-noel/s3aled:latest
docker logs s3aled
```

Pour l'ouvrir à d'autres, placez-la derrière un proxy en `https://`, mettez cette adresse dans `PUBLIC_URL` et ajoutez `-e TRUST_PROXY=true`.
</details>

## Sur un NAS

Possible quand le NAS fait tourner Docker : *Container Manager* chez Synology, *Container Station* chez QNAP, ou Portainer.

1. Créez un dossier pour S3aled, par exemple `docker/s3aled`, et un dossier `data` dedans.
2. Créez un projet nommé `s3aled` dans ce dossier, avec le contenu de [`compose.yml`](../../compose.yml).
3. À côté, créez un fichier nommé `.env` :
   ```ini
   PUBLIC_URL=https://fichiers.example.com
   S3ALED_BIND=0.0.0.0
   S3ALED_PORT=8080
   S3ALED_DATA=./data
   ```
4. Donnez le dossier `data` à l'utilisateur `1000`, qui fait tourner S3aled : `sudo chown -R 1000:1000 data`.
5. Démarrez le projet. Le [code d'installation](#retrouver-le-code-dinstallation) est dans le journal du conteneur.
6. Pour `https://`, utilisez le proxy inversé du NAS : de `https://fichiers.example.com` vers `http://localhost:8080`. Chez Synology : **Panneau de configuration**, **Portail de connexion**, **Avancé**.

## Derrière votre proxy

Lancez l'installateur et répondez **4**. S3aled écoute alors sur `127.0.0.1:8080`, et votre proxy fait le reste. Il doit transmettre `X-Forwarded-For`, et laisser passer les grosses requêtes si vous gardez les fichiers sur le disque du serveur.

<details open>
<summary><b>Caddy</b></summary>

```caddy
fichiers.example.com {
    reverse_proxy 127.0.0.1:8080
}
```
</details>

<details>
<summary><b>nginx</b></summary>

```nginx
server {
    listen 443 ssl;
    http2 on;
    server_name fichiers.example.com;
    # ssl_certificate …; ssl_certificate_key …;

    client_max_body_size 0;
    proxy_request_buffering off;
    proxy_buffering off;
    proxy_read_timeout 1h;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```
</details>

<details>
<summary><b>Traefik, par étiquettes</b></summary>

Dans un fichier `compose.override.yml`, à côté de `compose.yml` :

```yaml
services:
  s3aled:
    networks: [default, traefik]
    labels:
      - traefik.enable=true
      - traefik.http.routers.s3aled.rule=Host(`fichiers.example.com`)
      - traefik.http.routers.s3aled.entrypoints=websecure
      - traefik.http.routers.s3aled.tls.certresolver=letsencrypt
      - traefik.http.services.s3aled.loadbalancer.server.port=8080
networks:
  traefik:
    external: true
```

Remplacez `traefik`, `websecure` et `letsencrypt` par les noms de votre installation.
</details>

> [!CAUTION]
> Avec `TRUST_PROXY=true`, que Docker active, S3aled croit l'adresse donnée par le proxy. Gardez son port fermé à internet : seul le proxy doit l'atteindre.

## Linux, sans Docker

Comme service du système, pour Ubuntu, Debian, Fedora et les autres systèmes avec `systemd` :

```sh
curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install-server.sh | sudo sh -s -- fichiers.example.com
```

Le script télécharge S3aled et Node.js, les vérifie et démarre le service. Placez ensuite un [proxy](#derrière-votre-proxy) devant.

| Quoi | Où |
| --- | --- |
| Programme | `/opt/s3aled` |
| Données | `/var/lib/s3aled` |
| Réglages | `/etc/s3aled.env`, puis `sudo systemctl restart s3aled` |
| Journal | `journalctl -u s3aled` |

## Depuis le code source

```sh
git clone https://github.com/Bastian-Noel/S3aled.git
cd S3aled
docker compose up -d --build
docker compose logs s3aled
```

La dernière commande montre le lien qui crée le premier compte. Pour un domaine, un tunnel ou un proxy, écrivez d'abord le fichier `.env` :

| Situation | `.env` |
| --- | --- |
| Serveur avec un domaine | `PUBLIC_URL=https://fichiers.example.com`<br>`COMPOSE_PROFILES=https`<br>`S3ALED_DOMAIN=fichiers.example.com` |
| Tunnel Cloudflare | `PUBLIC_URL=https://fichiers.example.com`<br>`COMPOSE_PROFILES=tunnel`<br>`TUNNEL_TOKEN=…` |
| Votre proxy | `PUBLIC_URL=https://fichiers.example.com` |

## Premiers pas

1. Le lien avec le code ouvre la création du **premier compte**. Il a tous les droits : choisissez un mot de passe long.
2. Un assistant demande **où garder les fichiers**. Le disque du serveur est prêt tout de suite ; [S3 ou R2](storage.md) convient aux gros volumes.
3. Le nom, les limites et les e-mails peuvent attendre. **Passer** laisse un bon réglage par défaut.
4. Envoyez-vous un fichier, et ouvrez le lien sur votre téléphone.
5. Activez les [sauvegardes](maintain.md#sauvegardes). C'est l'affaire d'une minute.

### Retrouver le code d'installation

Il est dans le journal. Il change à chaque démarrage, et sert une fois.

| Installation | Commande |
| --- | --- |
| Docker | `docker compose logs s3aled`, dans son dossier |
| Service Linux | `journalctl -u s3aled \| grep "Installation code"` |
| Windows, sans Docker | la fenêtre ouverte |

## Si cela ne marche pas

| Ce que vous voyez | Que faire |
| --- | --- |
| « Docker is not started » | Ouvrez Docker Desktop, attendez qu'il indique *running*, relancez la commande |
| « denied », au téléchargement de l'image | Un ancien identifiant GitHub est resté dans Docker. Lancez `docker logout ghcr.io`, puis recommencez |
| La page ne s'ouvre pas, sur un serveur | Vérifiez que le domaine mène au serveur, et que les ports 80 et 443 sont ouverts |
| « port is already allocated » | Un autre programme l'utilise. Écrivez `S3ALED_PORT=8081` dans `.env`, et le même port dans `PUBLIC_URL` |
| La page s'ouvre, mais l'envoi échoue aussitôt | `PUBLIC_URL` doit être exactement l'adresse de votre navigateur. Avec S3 ou R2, vérifiez la [règle CORS](storage.md#autoriser-le-site-cors) |
| « The database exists but its secrets are missing » | Remettez `secrets.json` dans le dossier des données, depuis votre copie |

D'autres réponses dans les [questions](faq.md).

---

[Documentation](README.md) · **Suite :** [Réglages](settings.md) · [Stockage](storage.md)
