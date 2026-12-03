const { EmbedBuilder } = require('discord.js');
var util = require('../util');
var fs = require('fs');
var path = require('path');
var botTrapPath = path.resolve("./botTrap.json");
var botTrapData;
var enabled = false;
var bannedUserIds = [];
var userMsgsTemp = {};

module.exports = (client, logChannels, config, botContext) => {
    async function onReady() {
        enabled = (config.botTrapAutoActive && !botContext.msgContentIntent) || config.forceBotTrap;
        if(fs.existsSync(botTrapPath)) {
            botTrapData = require(botTrapPath);
        } else {
            botTrapData = {};
        }
        try {
            var channel = await botContext.guild.channels.fetch(config.botTrapChannelId);
        } catch(err) {
            await logChannels.important.send(`Failed to get bot trap channel by ID.`);
            return;
        }
        try {
            var botMessage = await channel.messages.fetch(botTrapData.msgId);
        } catch(err) {
            var botMessage;
        }
        if(!enabled && (!botMessage || !botTrapData.hasOwnProperty('active') || botTrapData.active)) {
            let embed = new EmbedBuilder()
            .setTitle("The bot trap is inactive.")
            .setDescription("Only staff can see the channel at the moment. This channel will become active, visible, and start kicking people if message content intents are ever lost or if it is turned on with the `forceBotTrap` config setting. For now, your messages will just be deleted.")
            .setColor("Green");
            try {
                if(botMessage) {
                    await botMessage.edit({embeds:[embed]});
                } else {
                    throw Error();
                }
            } catch(err) {
                botTrapData.msgId = (await channel.send({embeds:[embed]})).id;
            }
            botTrapData.active = false;
            updateBotTrapFile();
            await channel.permissionOverwrites.edit(botContext.guild.roles.everyone, {ViewChannel: false});
        } else if(enabled && (!botMessage || !botTrapData.hasOwnProperty('active') || !botTrapData.active)) {
            let embed = new EmbedBuilder()
            .setTitle("Do NOT send messages here or you will be kicked!")
            .setDescription("This is a trap for bots. If you send a message here, you will be kicked from the server. We recommend hiding this channel from your channel list in <id:customize>.")
            .setColor("DarkRed");
            try {
                if(botMessage) {
                    await botMessage.edit({embeds:[embed]});
                } else {
                    throw Error();
                }
            } catch(err) {
                botTrapData.msgId = (await channel.send({embeds:[embed]})).id;
            }
            botTrapData.active = true;
            updateBotTrapFile();
            await channel.permissionOverwrites.edit(botContext.guild.roles.everyone, {ViewChannel: true});
        }
    }

    async function onMessage(message) {
        if(enabled) {
            if(bannedUserIds.includes(message.author.id)) {
                await message.delete();
                await logChannels.normal.send("A message in <#"+message.channel.id+"> from " + message.author.toString() + " (" + message.author.id + ") was caught after the user was temporarily banned and has now been deleted. (Note: This was done via `bannedUserIds`, which means that this message was processed/sent after the user had already been banned.)");
                return;
            }
            if(userMsgsTemp[message.author.id] && userMsgsTemp[message.author.id].length) {
                userMsgsTemp[message.author.id].push(message);
            } else {
                userMsgsTemp[message.author.id] = [message];
            }
            setTimeout(function() {
                let index = userMsgsTemp[message.author.id].indexOf(message);
                if(index==-1) return;
                userMsgsTemp[message.author.id].splice(index, 1);
                if(!userMsgsTemp[message.author.id].length) {
                    delete userMsgsTemp[message.author.id];
                }
            }, 120000);
        }
        if(message.channel.id != config.botTrapChannelId) return;
        if(!enabled) {
            await message.delete();
            return;
        }

        var user = message.member;
        var userId = user.id;
        bannedUserIds.push(userId);
        setTimeout(function(){
            let index = bannedUserIds.indexOf(userId);
            if(index==-1) return;
            bannedUserIds.splice(userId, 1);
        },120000);

        let botTrapGottemEmbed = new EmbedBuilder();
        botTrapGottemEmbed.setTitle("Bot Trap has caught a user!");
        botTrapGottemEmbed.setAuthor({name: message.author.username, iconURL: message.author.displayAvatarURL({extension:"png",size:2048})});
        botTrapGottemEmbed.setDescription(`${user?.displayName ? (user.displayName + " ("  + message.author.username + ")") : message.author.username} sent a message in <#${config.botTrapChannelId}>.\nThe user will now be kicked and all messages in the last 24 hours will be removed.`);
        botTrapGottemEmbed.setColor("Red");
        botTrapGottemEmbed.setFooter({text:"User ID: " + userId});
        await logChannels.important.send({embeds: [botTrapGottemEmbed]});

        try {
            let scamKickedEmbed = new EmbedBuilder();
            scamKickedEmbed.setTitle("Suspicious Activity");
            scamKickedEmbed.setDescription("You have been kicked from " + message.guild.name + " due to messages that seem to be created by a bot that has hijacked your account. Once you have verified that your account is back under your control, you can rejoin [here](https://discord.gg/eVQkMaTQw2).");
            scamKickedEmbed.setColor("DarkRed");
            await user.send({embeds: [scamKickedEmbed]});
            await logChannels.normal.send("DM succeeded!");
        } catch(err) {
            await logChannels.normal.send("DM failed. (DMs are likely disabled by the user.) Continuing regardless...");
        }

        try {
            await logChannels.normal.send("Attempting to ban user (temporarily in order to remove messages)...");
            if(util.hasRole(user, config.staffRoleList)) throw Error("Member is staff, ban protection activated");
            await user.ban({deleteMessageSeconds: 60 * 60 * 24, reason: ".scamkick run by "+message.member.user.username});
        } catch(err) {
            await logChannels.normal.send(`<@&${config.activeModeratorsId}> Warning! ${user} was unable to be banned!\nReason: ` + (err?(err.message??"syke lmao"):"syke lmao"));
            await message.delete();
            return;
        }
        await logChannels.normal.send("Ban succeeeded. Waiting 15 seconds to catch all messages...");
        await new Promise(resolve=>{setTimeout(resolve,15000)});
        await logChannels.normal.send("Attempting to delete any stray messages...");
        if(userMsgsTemp[userId] && userMsgsTemp[userId].length) {
            for(var i of userMsgsTemp[userId]) {
                try {
                    await i.delete();
                    await logChannels.normal.send("A message was caught after the user was temporarily banned and has now been deleted. (Dev Note: This was done via `userMsgsTemp`.)");
                } catch(err) {}
            }
        }
        await logChannels.normal.send("Attempt complete. Attempting to unban user...");

        try {
            await botContext.guild.bans.remove(userId);
            await logChannels.normal.send("Unban succeeded.");
        } catch(err) {
            await logChannels.normal.send(`<@&${config.activeModeratorsId}> Warning! ${user} was unable to be unbanned! Please ensure that user is able to rejoin server.\nReason: ` + (err?(err.message??"syke lmao"):"syke lmao"));
        }

    }

    function updateBotTrapFile() {
        fs.writeFileSync(botTrapPath, JSON.stringify(botTrapData, null, 2));
    }

    return {
        onReady,
        onMessage,
        botTrapData
    };
}
