const staffClients = new Set();

export function registerStaffClient(res) {
  staffClients.add(res);
  res.on('close', () => staffClients.delete(res));
}

export function broadcastStaff(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of staffClients) {
    try {
      client.write(payload);
    } catch {
      staffClients.delete(client);
    }
  }
}
