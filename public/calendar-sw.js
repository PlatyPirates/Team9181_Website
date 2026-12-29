// Keeps the Calendar app (/calendar-app) opening with no connection, the same way as the scouting app.
self.OFFLINE_APP = { cache: "calendar-app", page: "/calendar-app", wait: 1500 };
importScripts("/scout-sw.js");
