export async function getConversations(db) {
    const snap = await db.ref('adminData/whatsappConversations').orderByChild('updatedAt').once('value');
    const conversations = [];
    snap.forEach(child => {
        const val = child.val();
        conversations.push({
            id:           child.key,
            phone:        val.phone,
            profileName:  val.profileName || val.phone,
            lastMessage:  val.lastMessage,
            lastReply:    val.lastReply,
            updatedAt:    val.updatedAt,
            createdAt:    val.createdAt,
            messageCount: (val.messages || []).length,
        });
    });
    conversations.reverse();
    return conversations;
}

export async function getConversationMessages(db, id) {
    const snap = await db.ref(`adminData/whatsappConversations/${id}`).once('value');
    if (!snap.exists()) return null;
    return snap.val();
}

export async function deleteConversation(db, id) {
    await db.ref(`adminData/whatsappConversations/${id}`).remove();
}
