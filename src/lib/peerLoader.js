export async function loadPeer() {
  const { Peer } = await import('peerjs');
  return Peer;
}
