<%# partials/user_card.tpl - included by compose.tpl. Sees variables of the place it is included from
    (all data of compose.tpl + "user" and "options" set by "with" there) %>
+-- <%= user.name | upper %> (<%= options.title %>)
|   age:   <%= user.age %>
|   roles: <%= user.roles | join(", ") %>
<% if options.show_address %>
|   city:  <%= user.address.city %>, <%= user.address.street %>
<% endif %>
+--
