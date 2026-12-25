# Goldline Takeoff

Goldline Takeoff measures quantities on PDF drawings and puts them into the client's bill of quantities (BOQ).
It is a take-off tool in the style of PlanSwift, made for teams that share one set of drawings.

Free for anyone to use. Windows 10 / 11, 64-bit.

## Download

Get **Goldline-Takeoff-Setup-&lt;version&gt;.exe** from the [Releases](https://github.com/nabilmunla/goldline-takeoff/releases)
page and run it. It installs for everyone on the PC (asks for admin rights once) or just for you.
Windows may say "Windows protected your PC" (the setup has no paid certificate): press More info, then
Run anyway. Once installed, Goldline Takeoff keeps itself up to date (see Updates).

## Features

### 1. Area, length, count

The standard measures. Open a PDF drawing, type its scale (1:75) or measure a known dimension, and measure on it.
An area can have a thickness (volume) and a height (perimeter × height, for the walls of a shaft). Every change is
saved in the project as you make it.

![Measuring areas on a plan](assets/readme/takeoff.png)

### 2. Rooms and finishes

Draw a room once and give it its finishes: floor, skirting, walls and ceiling. The quantities are kept per
room. The doors and windows of the walls beside it can be taken over into the room, to correct its finishes. A typical room is measured once and counted as many times as it occurs. False ceilings, bulkheads and shadow
gaps can be drawn on another sheet, such as the reflected ceiling plan, and still belong to the room.

![Rooms and finishes](assets/readme/rooms.png)

### 3. Blockwork and structure

Draw blockwork walls with their height and thickness: length, area and volume, with doors and openings taken off.

Measure beams, columns, slabs, drop panels, stairs, shear walls, core walls, retaining walls, footings and rafts. Beams,
columns, walls, footings and stairs take their sizes from your schedules, typed or imported from Excel; slabs, drop
panels and rafts take the thickness you type. The app works out concrete and formwork, and steel from the ratio (kg/m³)
you give, and names what is missing from the total. Columns, shear walls and footings can be counted from their marks on the drawing.

**Finalize** adds it all up: finishes, blockwork, doors and structure, each in its own table, ready to link to the BOQ or
to export to Excel.

### 4. Revision overlay

When a new issue of a drawing arrives, it takes the old one's place and the take-offs stay on the sheet.
Shapes measured on the earlier revision are flagged "to check". Compare lays the earlier revision over the
new one, so you see what moved.

### 5. BOQ

Import the client's BOQ (Excel, .xlsx; one file or several). Link your take-offs to its items. The BOQ
quantity and the measured quantity stand side by side.

![BOQ tab with linked items](assets/readme/boq.png)

**Filled copy** puts the quantities back into the client's own file. Pick that file (.xlsx or .xlsm): the app
writes it again as a new file, "&lt;name&gt; - Filled Copy", with columns added after the last used one: a quantity
for each person who measured, their total (an administrator can name that column), and the difference from the BOQ. The client's file is never changed.
Items that are not in the BOQ go on an **Added lines** sheet.

![A filled copy: the client's sheet with the columns added](assets/readme/filled.png)

### 6. Live teamwork

Several people can work on one project at the same time, even on the same sheet of the same PDF. Each
person's changes reach the others within seconds.

### 7. Shared drawings

The project links to the PDFs where they already are on the server. The originals are never changed, moved
or copied into the project: everyone works from one set of drawings.

### 8. Heavy drawings

A drawing is read from the server once per PC; after that it opens from that PC's own working copy until
the file on the server changes. It is never loaded whole into memory: only the pages on screen are read, so
a bound set of 350 MB costs a few MB of memory. A sheet made of millions of separate little line pieces
(4 million or more) has its line work simplified on that working copy, drawn the same, so it opens at all.

### 9. Doors

Import the door schedule from Excel, or type it. Count the doors on the drawings: the app gives the number, the
openings to take off the walls, the lintels and the metres of subframe (none for metal doors, and it can be switched
off for any door).

### 10. Show only what you want to check

Show only floors, false ceilings, bulkheads, shadow gaps, one take-off or one person's work. Rooms that lack what you
picked are hatched. The lists, the BOQ tab and the Finalize tables follow the same choice, and say so.

### 11. Search and copy from drawings

Find a word, such as a door mark, on all sheets of the take-off. Box a part of a sheet and copy it as a picture, or a
table on it as an Excel table. The search and the table read the text in the PDF: a scanned
drawing has none.

## Teams and the shared folder

A shared folder (a Windows file share that everyone can reach) holds the accounts, projects and backups.
Each person points the app at it once.

The app also works for one person. Point it at a local folder. The first account is the administrator.

There are two roles:

- **Administrator** (at most 3)
- **Quantity surveyor**

Whoever starts a take-off imports its first BOQ. Later BOQ updates (a new issue of the BOQ, more bills)
are made by an administrator, who can also replace the BOQ, delete it and put it back. They reach everyone's copy
automatically, live. Administrators can rename a project, delete it and restore it.

Several take-offs can share one BOQ. A **combined filled copy** adds all of them up into the client's BOQ file.

## Backups

Every project is backed up automatically on each day it is worked on, into the shared folder. The app keeps:

- every daily backup for two weeks
- one backup a week for two months
- one backup a month for a year

**Back up now** makes a backup any time. The last 40 hand-made backups are kept.

An administrator, or the owner of the take-off, can roll a take-off back to a backup. The app first makes a
backup of the current state, and **Undo** takes the roll back away again.

Administrators can also open any backup as a new project, beside the current one.

![Backups](assets/readme/backups.png)

## Updates

When it starts, and about every 15 minutes, Goldline Takeoff looks at this repository's latest release and
downloads a new version by itself. It is put on before the sign-in, or before a project opens. While you work,
only a yellow button at the top says so: restart when you are ready. After the restart you are signed in again,
in the same project, on the same sheet. For this, who was signed in and what was open is kept on the PC,
encrypted for your Windows user, for one use within five minutes. No password is in it.

If you went back to an earlier version, or ran an older setup on a PC that had updated itself, the PC stays on it until you press
**Update**.

Every release is signed by its maker (Ed25519). The app checks each file against its SHA-256 hash. Anything
unsigned or changed is refused. No helper program is ever started for an update.

The app restarts onto the new version. If a new version fails to start, the app goes back to the version
before by itself. Now and then a version needs the setup again: the button at the
top says so, and its card opens the release page.

## Privacy

Your projects, drawings and BOQs stay on your PC and in your shared folder. Goldline Takeoff sends nothing
about you or your work: no user count, no problem reports, no crash reports, no analytics. The one thing it
does on the internet is look at this repository on GitHub for a new version, about every 15 minutes while it is open, and download it
without asking. Like any web host, GitHub sees your internet address each time.

## Building from source

Needs Node 22.

```
npm ci
npm run build
```

`npm test` runs the unit tests. The Windows setup is built with Go (`installer/`). How a release is made and
signed: [tools/README.md](tools/README.md).

## Licence

Goldline Takeoff is free software under the GNU Affero General Public License v3 or later (AGPL-3.0)
([LICENSE](LICENSE)), because it includes MuPDF, which is AGPL. The licences of every part inside it
are in [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt).

## About

Made by Nabil Munla, an engineer in the tendering department of a main contractor. Built with
[Claude](https://claude.com) by Anthropic.

It is the sibling of [Rev Radar](https://github.com/nabilmunla/rev-radar) and
[Greenline PDF Editor](https://github.com/nabilmunla/greenline-pdf-editor).

(The pictures are made from generated sample files.)
